<?php
namespace Eva\Framework;

if (!defined('ABSPATH')) { exit; }

/** 账号界面偏好和设置草稿独立存储，不修改站点配置。 */
final class Preferences
{
    public static function scope()
    {
        return get_current_blog_id() . ':' . get_current_user_id() . ':' . get_stylesheet();
    }

    private static function key($option)
    {
        return '_eva_pref_v1_' . get_current_blog_id() . '_' . ($option === '' ? 'ui' : md5(get_stylesheet() . ':' . $option));
    }

    public static function personal()
    {
        if (!get_current_user_id()) return [];
        $data = get_user_meta(get_current_user_id(), self::key(''), true);
        return is_array($data) ? $data : [];
    }

    private static function fields($option)
    {
        $root = \Eva::get_resolved($option);
        if (!$root || !current_user_can(trim($root['capability'] ?? '') ?: 'manage_options')) return false;
        $ids = $safe = [];
        foreach (array_merge([$option], (array) ($root['embedded_options'] ?? [])) as $id) {
            $opt = \Eva::get_resolved($id);
            if (!$opt || !current_user_can(trim($opt['capability'] ?? '') ?: 'manage_options')) continue;
            $group = Option_Journal::group($id, $opt['sections'] ?? [], []);
            if (array_intersect($ids, $group['fieldIds'])) continue;
            $ids = array_merge($ids, $group['fieldIds']);
            $safe = array_merge($safe, $group['recoverable']);
        }
        return [array_fill_keys($ids, true), array_fill_keys($safe, true)];
    }

    private static function move(&$list, $value, $limit, $remove = false, $append = false)
    {
        $list = array_values(array_diff((array) $list, [$value]));
        if (!$remove) {
            if ($append) $list[] = $value;
            else array_unshift($list, $value);
        }
        $list = array_slice($list, 0, $limit);
    }

    private static function ui(&$data, $op, $v, $change)
    {
        if ($op === 'opacity' && is_numeric($v) && $v >= 40 && $v <= 100) {
            $data[$op] = (int) $v;
            return;
        }
        if ($op === 'icons' && is_array($v) && count($v) <= 20) {
            // 同步的地址会在另一设备加载脚本，只接受 Iconfont 官方的 Symbol 项目。
            foreach ($v as $url) {
                if (!is_string($url) || !preg_match('~^https://at\.alicdn\.com/t/(?:c/)?font_[a-zA-Z0-9_-]+\.js$~D', $url)) {
                    throw new \InvalidArgumentException('仅支持同步阿里 Iconfont 的 HTTPS 项目地址。');
                }
            }
            $data[$op] = array_values(array_unique($v));
            return;
        }
        if (!is_string($v)) throw new \InvalidArgumentException('无效的偏好值。');
        if (in_array($op, ['colors', 'recentColors'], true) &&
            preg_match('/^(?:#[a-f0-9]{3,8}|(?:rgba?|hsla?)\([0-9., %+-]+\)|transparent)$/iD', $v) && strlen($v) < 64) {
            self::move($data[$op], $v, $op === 'colors' ? 12 : 8, !empty($change['remove']));
            return;
        }
        $choices = [
            'font' => ['default', 'jingnan'],
            'language' => array_column(\Eva::load_languages(), 'code'),
            'role' => array_column(\Eva::builder_preview_roles(), 'value'),
        ];
        if (!in_array($v, $choices[$op] ?? [], true)) throw new \InvalidArgumentException('不支持此界面偏好。');
        $data[$op] = $v;
    }

    private static function draft_value($value, $depth = 0)
    {
        if ($depth > 20) throw new \InvalidArgumentException('草稿内容层级过深。');
        if (is_array($value)) {
            foreach ($value as $key => $child) {
                if (in_array($key, ['__proto__','constructor','prototype'], true) ||
                    preg_match('/password|passwd|secret|token|private[_-]?key|api[_-]?key|credential|nonce/i', (string) $key)) {
                    throw new \InvalidArgumentException('草稿中含受保护的字段。');
                }
                $value[$key] = self::draft_value($child, $depth + 1);
            }
            return $value;
        }
        return is_string($value) ? wp_kses_post($value) : $value;
    }

    private static function workspace(&$data, $op, $v, $change, $allowed)
    {
        if ($op === 'star' || $op === 'recent') {
            if (!is_string($v) || !isset($allowed[0][$v])) throw new \InvalidArgumentException('设置项不可用。');
            self::move($data[$op === 'star' ? 'stars' : 'recent'], $v, $op === 'star' ? 500 : 12,
                !empty($change['remove']), !empty($change['append']));
            return;
        }
        $id = $change['id'] ?? '';
        if ($op !== 'draft' || !is_string($id) || !preg_match('/^[0-9]{12,14}-[a-z0-9]{1,32}$/D', $id)) {
            throw new \InvalidArgumentException('草稿标识无效。');
        }
        if (!empty($change['remove'])) {
            unset($data['drafts'][$id]);
            return;
        }
        $time = min((int) ($change['time'] ?? 0), (int) (microtime(true) * 1000));
        if ($time < (time() - WEEK_IN_SECONDS) * 1000 || !is_array($v) || !$v ||
            array_diff_key($v, $allowed[1]) || strlen(wp_json_encode($v)) > 262144) {
            throw new \InvalidArgumentException('草稿过期、包含不可同步字段或超过 256 KB。');
        }
        if (($data['drafts'][$id]['time'] ?? 0) > $time) return;
        $data['drafts'][$id] = ['time' => $time, 'values' => self::draft_value($v)];
        uasort($data['drafts'], static function ($a, $b) { return $b['time'] <=> $a['time']; });
        $data['drafts'] = array_slice($data['drafts'], 0, 20, true);
    }

    public static function request($raw)
    {
        $input = wp_unslash($raw);
        $user = get_current_user_id();
        if (!$user || !current_user_can('read') || ($input['scope'] ?? '') !== self::scope()) {
            return Rest::error('账号或站点已切换，请刷新页面。', 403);
        }
        $option = $input['option_id'] ?? '';
        $allowed = $option === '' ? null : self::fields($option);
        if ($allowed === false) return Rest::error('无权读取该设置页。', 403);
        $key = self::key($option);
        $release = Option_Journal::acquire($key . ':' . $user, false);
        if (!$release) return Rest::error('账号数据正在同步，请稍后重试。', 409);
        try {
            wp_cache_delete($user, 'user_meta');
            $raw = get_user_meta($user, $key, true);
            $before = $data = is_array($raw) ? $raw : [];
            foreach ($data['drafts'] ?? [] as $id => $draft) {
                if ($draft['time'] < (time() - WEEK_IN_SECONDS) * 1000) unset($data['drafts'][$id]);
            }
            foreach ($input['changes'] ?? [] as $change) {
                $op = $change['op'] ?? '';
                if (!is_string($op)) return Rest::error('操作无效。');
                $v = $change['value'] ?? null;
                if ($allowed) self::workspace($data, $op, $v, $change, $allowed);
                else self::ui($data, $op, $v, $change);
            }
            if (strlen(wp_json_encode($data)) > 2097152) return Rest::error('草稿库已满，请先清理旧草稿。', 413);
            if ($data !== $before && !update_user_meta($user, $key, wp_slash($data))) return Rest::error('同步失败。', 500);
            if ($allowed) {
                foreach (['stars','recent'] as $name) {
                    $data[$name] = array_values(array_intersect($data[$name] ?? [], array_keys($allowed[0])));
                }
                foreach ($data['drafts'] ?? [] as $id => $draft) {
                    $data['drafts'][$id]['values'] = array_intersect_key($draft['values'], $allowed[1]);
                    if (!$data['drafts'][$id]['values']) unset($data['drafts'][$id]);
                }
            }
            $response = rest_ensure_response($data);
            $response->header('Cache-Control', 'private, no-store');
            return $response;
        } catch (\InvalidArgumentException $e) {
            return Rest::error($e->getMessage());
        } finally { $release(); }
    }
}
