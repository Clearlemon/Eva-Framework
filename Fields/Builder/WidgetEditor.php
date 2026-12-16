<?php

namespace Eva\Framework\Builder;

use Eva\Framework\Data;
use Eva\Framework\Eva_Widget_Instance;
use Eva\Framework\Rest;

if (!defined('ABSPATH')) {
  exit;
}

/** 增删和拖放仅修改原生小工具分配，不把小工具保存成 Builder 组件。 */
class WidgetEditor
{
  public static function ajax_change()
  {
      check_ajax_referer('eva_fw_guide', 'nonce');
      \Eva\Framework\Rest::legacy(self::request_change($_POST));
  }

  /** Shared domain operation for REST and legacy AJAX callers. */
  public static function request_change($input)
  {
    if (!current_user_can('edit_theme_options')) {
      return \Eva\Framework\Rest::error(array('message' => '您没有管理小工具的权限。'), 403);
      return;
    }
    $args = array();
    foreach (array('operation', 'area', 'widget', 'before') as $key) {
      $args[$key] = isset($input[$key]) && is_string($input[$key]) ? sanitize_key(wp_unslash($input[$key])) : '';
    }
    $result = self::change($args['operation'], $args['area'], $args['widget'], $args['before']);
    if (is_wp_error($result)) {
      return \Eva\Framework\Rest::error(array('message' => $result->get_error_message()), 400);
      return;
    }
    return $result;
  }

  /** 预览和保存只接受已分配到该区域的 Eva 实例，绝不从客户端接收字段定义或回调。 */
  public static function request_settings($input)
  {
    global $wp_registered_sidebars, $wp_registered_widgets;
    if (!current_user_can('edit_theme_options')) {
      return Rest::error('您没有管理小工具的权限。', 403);
    }
    $operation = $input['operation'] ?? '';
    $id = sanitize_key($input['widget'] ?? '');
    $area = sanitize_key($input['area'] ?? '');
    $values = Rest::decode($input['values'] ?? null);
    $registration = $wp_registered_widgets[$id] ?? array();
    $widget = $registration['callback'][0] ?? null;
    $number = (int) ($registration['params'][0]['number'] ?? 0);
    if (!$widget instanceof Eva_Widget_Instance || $number < 1 || $id !== $widget->id_base . '-' . $number
        || !isset($wp_registered_sidebars[$area]) || !is_array($values) || !in_array($operation, array('save', 'preview'), true)) {
      return Rest::error('无法编辑这个小工具。');
    }
    $sections = \Eva::get_widgets()[$widget->id_base]['sections'] ?? array();
    if (!$sections) { return Rest::error('小工具没有注册 Eva 字段。'); }

    // 同类型的多个编号共用工厂对象，不能改变其他实例的当前编号。
    $widget = clone $widget;
    $widget->_set($number);
    $edit = static function () use ($input, $operation, $area, $id, $widget, $number, $sections, $values, $wp_registered_sidebars) {
      $settings = $widget->get_settings();
      if (!isset($settings[$number]) || !in_array($id, wp_get_sidebars_widgets()[$area] ?? array(), true)) {
        return Rest::error('该小工具的位置已变化，请刷新内容。', 409);
      }
      $old = $settings[$number];
      if (!hash_equals(wp_hash(serialize($old)), (string) ($input['revision'] ?? ''))) {
        return Rest::error('小工具已在别处修改，请还原草稿并刷新内容。', 409);
      }
      $instance = $widget->update($values, $old);
      if ($operation === 'preview') {
        $args = $wp_registered_sidebars[$area];
        $args['widget_id'] = $id;
        $args['widget_name'] = $widget->name;
        $post_id = absint($input['preview_post'] ?? 0);
        if ($post_id && get_post_type($post_id) === 'post' && is_post_publicly_viewable($post_id)) {
          $args['eva_preview_post'] = $post_id;
        }
        // 仅替换预览画布中原有外壳的内容，保留该侧栏的位置和其他小工具的交互状态。
        $args['before_widget'] = $args['after_widget'] = '';
        $previous = $GLOBALS['eva_builder_preview_authorized'] ?? null;
        $user = wp_get_current_user();
        $GLOBALS['eva_builder_preview_authorized'] = true;
        ob_start();
        try {
          if (current_user_can('manage_options')) {
            \Eva::apply_builder_preview_role($input['preview_role'] ?? 'current');
          }
          $widget->widget($args, $instance);
          return array('html' => (string) ob_get_contents());
        } finally {
          ob_end_clean();
          $GLOBALS['current_user'] = $user;
          $GLOBALS['eva_builder_preview_authorized'] = $previous;
        }
      }
      $errors = Data::validate_by_sections($sections, $values, true);
      if ($errors) { return Rest::error(reset($errors)); }
      $instance = apply_filters('widget_update_callback', $instance, $values, $old, $widget);
      if (!is_array($instance)) { return Rest::error('小工具更新被取消。'); }
      $settings[$number] = $instance;
      $widget->save_settings($settings);
      $saved = $widget->get_settings();
      if (($saved[$number] ?? null) !== $instance) { return Rest::error('小工具保存失败，请重试。', 500); }
      return NativeWidgets::editor_values($widget, $sections, $instance);
    };
    return $operation === 'preview' ? $edit() : self::with_lock($edit);
  }

  public static function change($operation, $area, $widget_id, $before = '')
  {
    global $wp_registered_sidebars, $wp_registered_widgets, $wp_widget_factory;
    if (!in_array($operation, array('add', 'move', 'remove'), true) || !isset($wp_registered_sidebars[$area])) {
      return new \WP_Error('invalid_area', '请选择有效的小工具区域。');
    }
    $factory_widget = null;
    if ($operation === 'add') {
      foreach ((array) ($wp_widget_factory->widgets ?? array()) as $widget) {
        if ($widget instanceof \WP_Widget && $widget->id_base === $widget_id) {
          $factory_widget = clone $widget;
          break;
        }
      }
      if (!$factory_widget) { return new \WP_Error('invalid_widget', '这个小工具类型不存在。'); }
    } elseif (!isset($wp_registered_widgets[$widget_id])) {
      return new \WP_Error('invalid_widget', '这个小工具不存在，请刷新内容。');
    }

    return self::with_lock(static function () use ($operation, $area, $widget_id, $before, $factory_widget) {
      $areas = wp_get_sidebars_widgets();
      if ($operation === 'remove' && !in_array($widget_id, (array) ($areas[$area] ?? array()), true)) {
        return new \WP_Error('invalid_widget', '这个小工具已不在当前区域，请刷新内容。');
      }
      if ($operation !== 'remove' && $before !== '' && !in_array($before, (array) ($areas[$area] ?? array()), true)) {
        return new \WP_Error('invalid_position', '排序位置已变化，请刷新后重试。');
      }
      if ($operation === 'add') {
        $settings = (array) $factory_widget->get_settings();
        $numbers = array_filter(array_keys($settings), static function ($key) { return ctype_digit((string) $key); });
        $number = max(array_merge(array(1), array_map('intval', $numbers))) + 1;
        $settings[$number] = array();
        $factory_widget->save_settings($settings);
        $factory_widget->_set($number);
        $factory_widget->_register_one($number);
        $widget_id = $factory_widget->id;
      }
      if ($operation === 'remove' || $widget_id !== $before) {
        foreach ($areas as $id => $items) {
          if (is_array($items)) { $areas[$id] = array_values(array_diff($items, array($widget_id))); }
        }
        if ($operation === 'remove') {
          // 移入原生未启用区域，保留实例配置，方便在小工具编辑器中恢复。
          $areas['wp_inactive_widgets'] = array_merge((array) ($areas['wp_inactive_widgets'] ?? array()), array($widget_id));
        } else {
          $items = (array) ($areas[$area] ?? array());
          $at = $before !== '' ? array_search($before, $items, true) : count($items);
          array_splice($items, $at, 0, array($widget_id));
          $areas[$area] = $items;
        }
        wp_set_sidebars_widgets($areas);
      }
      return array_merge(NativeWidgets::data(), array('widget_id' => $widget_id, 'area_id' => $area));
    });
  }

  /** 分配和保存都会写入同一类型的实例数组，共用锁避免互相覆盖。 */
  private static function with_lock($callback)
  {
    $lock_key = 'eva_fw_widget_editor_lock';
    $previous = get_option($lock_key);
    if (is_array($previous) && (int) ($previous['expires'] ?? 0) < time()) { delete_option($lock_key); }
    $lock = array('token' => wp_generate_uuid4(), 'expires' => time() + 30);
    if (!add_option($lock_key, $lock, '', false)) {
      return Rest::error('小工具正在保存，请稍后重试。', 409);
    }
    try {
      return $callback();
    } finally {
      if (get_option($lock_key) === $lock) { delete_option($lock_key); }
    }
  }
}
