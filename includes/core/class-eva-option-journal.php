<?php

namespace Eva\Framework;

if (!defined('ABSPATH')) {
    exit;
}

/** 设置页版本与普通字段历史。页面布局和菜单继续使用各自的 SaveHistory。 */
final class Option_Journal
{
    const LIMIT = 20;

    public static function revision($values)
    {
        return wp_hash(serialize($values), 'nonce');
    }

    private static function key($id)
    {
        return 'eva_options_log_' . md5(get_stylesheet() . ':' . $id);
    }

    /** 串行化同一容器的检查和写入。异常中断留下的锁可在两分钟后回收。 */
    public static function acquire($id, $network)
    {
        global $wpdb;
        $key = 'eva_options_lock_' . md5(($network ? 'network:' : 'site:') . $id);
        $token = (time() + 120) . ':' . wp_generate_uuid4();
        $table = $network ? $wpdb->get_blog_prefix(get_main_site_id()) . 'options' : $wpdb->options;
        // add_option 在并发插入时可更新重复键，锁必须依赖数据库唯一键且不可覆盖。
        $old = $wpdb->get_var($wpdb->prepare("SELECT option_value FROM {$table} WHERE option_name = %s", $key));
        if ($old !== null) {
            if ((int) $old >= time()) return false;
            $wpdb->delete($table, ['option_name' => $key, 'option_value' => $old], ['%s', '%s']);
        }
        $inserted = $wpdb->query($wpdb->prepare(
            "INSERT IGNORE INTO {$table} (option_name, option_value, autoload) VALUES (%s, %s, 'no')",
            $key, $token
        ));
        if ($inserted !== 1) return false;
        return static function () use ($wpdb, $table, $key, $token) {
            $wpdb->delete($table, ['option_name' => $key, 'option_value' => $token], ['%s', '%s']);
        };
    }

    /** 请求启动时可能已加载旧的自动加载选项。在锁内刷新对应的读缓存。 */
    public static function fresh_values($id, $database)
    {
        if ($database === 'network' && is_multisite()) {
            wp_cache_delete(get_current_network_id() . ':' . $id, 'site-options');
            wp_cache_delete(get_current_network_id() . ':notoptions', 'site-options');
        } elseif ($database === 'transient' && wp_using_ext_object_cache()) {
            wp_cache_get($id, 'transient', true);
        } else {
            $key = $database === 'theme_mod' ? 'theme_mods_' . get_stylesheet() :
                ($database === 'transient' ? '_transient_' . $id : $id);
            wp_cache_delete('alloptions', 'options');
            wp_cache_delete('notoptions', 'options');
            wp_cache_delete($key, 'options');
        }
        return \Eva::get_values($id);
    }

    /** 敏感项不进入历史或本地草稿；包含此类子项时，整个复合值都不留副本。 */
    private static function private_field($field)
    {
        if (!empty($field['sensitive']) || !empty($field['private']) || !empty($field['password']) ||
            isset($field['history']) && !$field['history'] || isset($field['draft']) && !$field['draft']) {
            return true;
        }
        $type = $field['type'] ?? '';
        if (in_array($type, ['hidden', 'password', 'secret', 'builder', 'theme_backup', 'management_list', 'management_list_demo', 'code_editor', 'callback', 'html', 'content', 'notice', 'subheading', 'heading', 'submessage'], true)) {
            return true;
        }
        $label = is_string($field['title'] ?? null) ? $field['title'] : '';
        $hint = implode(' ', array_filter([$field['id'] ?? '', $label, $field['input_type'] ?? '', $field['inputType'] ?? '', $field['attributes']['type'] ?? ''], 'is_string'));
        if (preg_match('/pass(word|wd)?\b|password|secret|token|api[_-]?key|private[_-]?key|credential|access[_-]?key|auth[_-]?key|license|nonce|pass[_-]|密码|口令|令牌|密钥|凭据|授权码/i', $hint)) {
            return true;
        }
        foreach (['fields', 'items', 'tabs', 'sections'] as $list) {
            foreach ((array) ($field[$list] ?? []) as $child) {
                if (is_array($child) && self::private_field($child)) return true;
            }
        }
        return false;
    }

    public static function group($id, $sections, $raw)
    {
        $ids = [];
        $safe = [];
        foreach ($sections as $section) {
            foreach ($section['fields'] ?? [] as $field) {
                if (empty($field['id'])) continue;
                $name = (string) $field['id'];
                $ids[] = $name;
                if (($field['save'] ?? true) && empty($field['disabled']) && empty($field['readonly']) && !self::private_field($field)) {
                    $safe[] = $name;
                }
            }
        }
        return [
            'optionId' => $id, 'fieldIds' => array_values(array_unique($ids)),
            'recoverable' => array_values(array_unique($safe)), 'revision' => self::revision($raw),
        ];
    }

    private static function snapshot($sections, $allowed, $values)
    {
        $out = [];
        foreach ($sections as $section) {
            foreach ($section['fields'] ?? [] as $field) {
                $id = $field['id'] ?? '';
                if (!in_array((string) $id, $allowed, true)) continue;
                $out[$id] = array_key_exists($id, $values) ? $values[$id] : ($field['default'] ?? '');
            }
        }
        return $out;
    }

    public static function record($id, $sections, $before, $after)
    {
        $allowed = self::group($id, $sections, [])['recoverable'];
        $old = self::snapshot($sections, $allowed, $before);
        $new = self::snapshot($sections, $allowed, $after);
        if ($old === $new) return;
        $key = self::key($id);
        $rows = (array) get_option($key, []);
        $current = $rows[0]['values'] ?? null;
        $entry = ['time' => time(), 'author' => get_current_user_id()];
        if ($current !== $old) {
            array_unshift($rows, ['id' => wp_generate_uuid4(), 'values' => $old, 'before' => true, 'time' => time(), 'author' => 0]);
        }
        array_unshift($rows, $entry + ['id' => wp_generate_uuid4(), 'values' => $new]);
        update_option($key, array_slice($rows, 0, self::LIMIT), false);
    }

    /** 只读列表和选中的版本，恢复操作仍需经标准保存入口校验。 */
    public static function history($input)
    {
        $id = sanitize_text_field(wp_unslash($input['option_id'] ?? ''));
        $opt = \Eva::get_resolved($id);
        if (!$opt || !current_user_can(trim((string) ($opt['capability'] ?? '')) ?: 'manage_options')) {
            return Rest::error(['message' => '没有查看此设置历史的权限'], 403);
        }
        $wanted = sanitize_text_field(wp_unslash($input['history_id'] ?? ''));
        $safe = self::group($id, $opt['sections'], [])['recoverable'];
        $entries = [];
        foreach ((array) get_option(self::key($id), []) as $row) {
            if ($wanted !== '') {
                if ($row['id'] === $wanted) {
                    return ['values' => array_intersect_key($row['values'], array_flip($safe))];
                }
                continue;
            }
            $user = $row['author'] ? get_userdata($row['author']) : false;
            $entries[] = [
                'id' => $row['id'], 'time' => $row['time'],
                'author' => $user ? $user->display_name : '', 'before' => !empty($row['before']),
            ];
        }
        return $wanted === '' ? ['entries' => $entries] : Rest::error(['message' => '该版本已过期，请刷新历史列表'], 404);
    }
}
