<?php

// 独立插件入口，不在主题内嵌模式下加载。
if (! defined('ABSPATH')) {
    exit;
}

// 等主题和扩展完成注册，在独立页 rewrite 规则生成前补上默认演示页。
add_action('init', static function () {
    if (! apply_filters('eva_fw_demo_enabled', true)) {
        return;
    }
    // 旧宿主如果占用了 eva_demo，独立插件改用自己的备用容器。
    $registered = \Eva::get('eva_demo');
    $eva_demo_option_id = $registered && $registered['menu_slug'] !== 'eva-framework' ? 'eva_framework_demo' : 'eva_demo';
    if (\Eva::get($eva_demo_option_id)) {
        return;
    }
    $eva_demo_standalone = true;
    require EVA_FW_DIR . 'includes/demo-options.php';
}, 0);

// 插件列表的设置入口绑定 Eva 自己的演示容器。
add_filter('plugin_action_links_' . plugin_basename(EVA_FW_FILE), static function ($links) {
    $registered = \Eva::get_by_slug('eva-framework');
    if (! in_array($registered['option_id'] ?? '', ['eva_demo', 'eva_framework_demo'], true)) {
        return $links;
    }
    $demo = \Eva::get_resolved($registered['option_id']);
    if (($demo['menu_slug'] ?? '') !== 'eva-framework' || ! current_user_can($demo['capability'])) {
        return $links;
    }
    $url = ($demo['standalone'] ?? true)
        ? \Eva\Framework\Standalone::url($demo['menu_slug'])
        : admin_url('admin.php?page=' . $demo['menu_slug']);
    array_unshift($links, '<a href="' . esc_url($url) . '">' . esc_html__('Settings') . '</a>');
    return $links;
});
