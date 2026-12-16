<?php

namespace Eva\Framework\Builder;

/**
 * Eva 页面构建器：WordPress 原生小工具区域模块。
 */
class NativeWidgets
{
  /** 区域标记仅用于授权预览，自动跟随主题注册的 WordPress 侧栏。 */
  public static function register_preview()
  {
    add_action('dynamic_sidebar_before', array(self::class, 'preview_before'), 10, 2);
    add_action('dynamic_sidebar_after', array(self::class, 'preview_after'), 10, 2);
    add_filter('dynamic_sidebar_params', array(self::class, 'preview_instance'));
  }

  /** 标记实际实例，保留主题原来的卡片 DOM 和前台输出。 */
  public static function preview_instance($params)
  {
    if (!\Eva::is_builder_preview() || empty($params[0]['widget_id'])) { return $params; }
    $id = esc_attr($params[0]['widget_id']);
    $before = $params[0]['before_widget'] ?? '';
    $tag = preg_replace('/^(\s*<[a-zA-Z][\w:-]*)\b/', '$1 data-eva-widget-id="' . $id . '"', $before, 1, $count);
    if ($count) {
      $params[0]['before_widget'] = $tag;
    } else {
      $params[0]['before_widget'] = '<div data-eva-widget-id="' . $id . '">' . $before;
      $params[0]['after_widget'] .= '</div>';
    }
    return $params;
  }

  public static function preview_before($id, $active = false)
  {
    global $wp_registered_sidebars;
    if (!\Eva::is_builder_preview() || !isset($wp_registered_sidebars[$id])) { return; }
    $name = $wp_registered_sidebars[$id]['name'];
    $post = is_singular('post') ? (int) get_queried_object_id() : 0;
    $slot = $wp_registered_sidebars[$id]['eva_builder_slot'] ?? '';
    $attr = $slot !== '' ? ' data-eva-widget-slot="' . esc_attr($slot) . '"' : '';
    echo '<div class="eva-builder-widget-area" data-eva-widget-area="' . esc_attr($id) . '" data-eva-widget-post="' . $post . '" data-eva-widget-label="' . esc_attr($name) . '"' . $attr . '>';
  }

  public static function preview_after($id, $active = false)
  {
    global $wp_registered_sidebars;
    if (\Eva::is_builder_preview() && isset($wp_registered_sidebars[$id])) {
      echo '</div>';
    }
  }

  /** 只读取区域与已注册字段，不执行小工具输出或修改配置。 */
  public static function ajax_get()
  {
      check_ajax_referer('eva_fw_guide', 'nonce');
      \Eva\Framework\Rest::legacy(self::request_get($_POST));
  }

  /** Shared domain operation for REST and legacy AJAX callers. */
  public static function request_get($input)
  {
    if (!current_user_can('edit_theme_options')) {
      return \Eva\Framework\Rest::error(array('message' => '您没有管理小工具的权限。'), 403);
      return;
    }
    return self::data();
  }

  public static function data()
  {
    global $wp_registered_sidebars, $wp_registered_widgets, $wp_widget_factory;

    $assigned = wp_get_sidebars_widgets();
    $registered = current_user_can('edit_theme_options') ? \Eva::get_widgets() : array();
    $schemas = array();
    $areas = array();
    foreach ((array) $wp_registered_sidebars as $id => $sidebar) {
      $items = array();
      foreach ((array) ($assigned[$id] ?? array()) as $widget_id) {
        $widget = $wp_registered_widgets[$widget_id] ?? null;
        if (!$widget) {
          continue;
        }
        $title = '';
        $editor = array();
        $object = is_array($widget['callback'] ?? null) ? ($widget['callback'][0] ?? null) : null;
        if ($object instanceof \WP_Widget) {
          $settings = $object->get_settings();
          $number = $widget['params'][0]['number'] ?? 0;
          $title = isset($settings[$number]['title']) && is_scalar($settings[$number]['title']) ? wp_strip_all_tags((string) $settings[$number]['title']) : '';
          // 仅开放 Eva 注册过的字段。第三方 WP_Widget 的私有配置不发往浏览器。
          $base = $object->id_base;
          if ($object instanceof \Eva\Framework\Eva_Widget_Instance && !empty($registered[$base]['sections'])) {
            $sections = $registered[$base]['sections'];
            if (!isset($schemas[$base])) {
              $schemas[$base] = \Eva::prepare_sections($sections);
            }
            $stored = (array) ($settings[$number] ?? array());
            $editor = self::editor_values($object, $sections, $stored) + array('base' => $base, 'number' => $number);
          }
        }
        $items[] = $editor + array(
          'id'    => (string) $widget_id,
          'name'  => wp_strip_all_tags((string) $widget['name']),
          'title' => $title,
        );
      }
      $areas[] = array(
        'id'          => (string) $id,
        'name'        => wp_strip_all_tags((string) $sidebar['name']),
        'slot'        => (string) ($sidebar['eva_builder_slot'] ?? ''),
        'description' => wp_strip_all_tags((string) ($sidebar['description'] ?? '')),
        'items'       => $items,
      );
    }

    $available = array();
    foreach ((array) ($wp_widget_factory->widgets ?? array()) as $widget) {
      if ($widget instanceof \WP_Widget) {
        $cfg = $registered[$widget->id_base] ?? array();
        $available[] = array(
          'id' => $widget->id_base,
          'name' => wp_strip_all_tags((string) $widget->name),
          'preview_placeholder' => sanitize_key($cfg['preview_placeholder'] ?? 'media'),
        );
      }
    }
    return array('areas' => $areas, 'available' => $available, 'schemas' => $schemas, 'editor_url' => admin_url('widgets.php'));
  }

  public static function editor_values($widget, $sections, $stored)
  {
    $values = $widget->editor_values($stored);
    return array(
      'values'   => (object) \Eva\Framework\Csf_Compat::values_to_eva($sections, $values),
      'revision' => wp_hash(serialize($stored)),
    );
  }

  public static function register()
  {
    \Eva::createBuilderModule('wp_widgets', array(
      'label'  => '小工具',
      'icon'   => 'ri-layout-grid-line',
      'group'  => 'WordPress 原生',
      'fields' => array_merge(self::fields(), Native::fields()),
      'render' => array(self::class, 'render'),
    ));
  }

  private static function fields()
  {
    return array(
      array(
        'id'          => 'Native_Widget_Area',
        'type'        => 'select',
        'title'       => '小工具区域',
        'source'      => 'sidebars',
        'ajax'        => true,
        'searchable'  => true,
        'placeholder' => '选择 WordPress 小工具区域',
        'default'     => '',
      ),
    );
  }

  public static function render($values, $item = array())
  {
    $settings = array_merge(array(
      'Native_Widget_Area' => '',
    ), Native::defaults(), (array) $values);

    if (! Native::can_render($settings)) {
      return '';
    }

    $sidebar_id = sanitize_key((string) $settings['Native_Widget_Area']);
    if ($sidebar_id === '' || ! function_exists('dynamic_sidebar')) {
      return '';
    }

    ob_start();
    $rendered = dynamic_sidebar($sidebar_id);
    $html     = (string) ob_get_clean();
    if (! $rendered && trim($html) === '') {
      return '';
    }

    return Native::frame($settings, $item, 'module-widgets', '<div class="eva-builder-native-widgets">' . $html . '</div>');
  }
}


