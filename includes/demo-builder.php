<?php

namespace Eva\Framework\Demo;

if (! defined('ABSPATH')) {
    exit;
}

/** 独立演示构建器使用站点的公开页面作为预览。 */
class Builder
{
    private const SECTION = 'field-builder';
    private const FIELD = 'page_blocks';
    private const PREVIEW_PAGE = 'eva_demo_builder_page';
    private const TEXT = 'eva_demo_text';

    private const PAGES = [
        'home' => ['label' => '首页', 'icon' => 'ri-home-4-line'],
        'category' => ['label' => '分类详情', 'icon' => 'ri-folder-3-line'],
        'single' => ['label' => '文章页', 'icon' => 'ri-article-line'],
        'tag' => ['label' => '标签详情', 'icon' => 'ri-hashtag'],
    ];

    public static function register($option_id, $standalone)
    {
        \Eva::createBuilderModule(self::TEXT, [
            'label' => '示例文本',
            'icon' => 'ri-text',
            'group' => 'Eva 示例组件',
            'show_in_library' => false,
            'fields' => [
                ['id' => 'content', 'type' => 'text', 'title' => '文本内容', 'default' => '这是一段示例文本。'],
            ],
            'preview' => '<p>{{ content }}</p>',
            'render' => static function ($values) {
                return '<p>' . esc_html($values['content'] ?? '') . '</p>';
            },
        ]);

        \Eva::createSection($option_id, [
            'id' => self::SECTION,
            'title' => '页面构建器',
            'icon' => 'ri-layout-masonry-line',
            'fields' => [[
                'id' => self::FIELD,
                'type' => 'builder',
                'title' => '页面内容',
                'desc' => '选择站点已有的页面类型，在画布中预览示例组件。',
                'module_types' => [self::TEXT],
                'menu_location_data' => '__registered_nav_menus__',
                'global_label' => '布局示例',
                'global_fields' => [
                    ['id' => 'demo_global_mode', 'type' => 'select', 'title' => '布局模式', 'options' => ['wide' => '宽屏', 'boxed' => '盒装', 'fluid' => '流式'], 'default' => 'wide', 'width' => '1/2'],
                    ['id' => 'demo_global_note', 'type' => 'text', 'title' => '布局备注', 'default' => '这是全局设置 tab 的示例。', 'width' => '1/2'],
                ],
                'slots' => self::slots('home'),
                'default' => ['slots' => ['main' => [], 'after_main' => []]],
                'width' => 'full',
            ]],
        ]);

        if ($standalone) {
            add_filter('eva_' . $option_id . '_sections', [self::class, 'resolve_pages']);
            add_action('wp_footer', static function () use ($option_id) {
                self::render_preview_slots($option_id);
            }, 98);
        }
    }

    /** 在解析演示设置时读取可用页面，普通前台请求只需注册字段。 */
    public static function resolve_pages($sections)
    {
        foreach ($sections as $section_index => $section) {
            if (($section['id'] ?? '') !== self::SECTION) {
                continue;
            }
            foreach ($section['fields'] ?? [] as $field_index => $field) {
                if (($field['id'] ?? '') === self::FIELD) {
                    $sections[$section_index]['fields'][$field_index]['pages'] = $field['pages'] ?? self::preview_pages();
                    return $sections;
                }
            }
        }

        return $sections;
    }

    private static function preview_pages()
    {
        $posts = get_posts([
            'post_type' => 'post',
            'post_status' => 'publish',
            'has_password' => false,
            'posts_per_page' => 1,
            'fields' => 'ids',
        ]);
        $targets = [
            'home' => home_url('/'),
            'category' => self::archive_url('category'),
            'single' => $posts ? get_permalink(reset($posts)) : '',
            'tag' => self::archive_url('post_tag'),
        ];
        $pages = [];
        foreach (self::PAGES as $id => $page) {
            if (empty($targets[$id])) {
                continue;
            }
            $pages[] = $page + [
                'id' => $id,
                'preview_url' => add_query_arg(['eva_builder_preview' => '1', self::PREVIEW_PAGE => $id], $targets[$id]),
                'slots' => self::slots($id),
            ];
        }

        return $pages;
    }

    private static function archive_url($taxonomy)
    {
        $terms = get_terms([
            'taxonomy' => $taxonomy,
            'hide_empty' => false,
            'orderby' => 'count',
            'order' => 'DESC',
            'number' => 1,
        ]);
        if (is_wp_error($terms) || ! $terms) {
            return '';
        }

        $url = get_term_link(reset($terms));
        return is_string($url) ? $url : '';
    }

    /** 首页使用已有的保存键，其他页面分别保存自己的演示组件。 */
    private static function slots($page)
    {
        $prefix = $page === 'home' ? '' : $page . '_';
        return [
            ['id' => $prefix . 'main', 'label' => '内容上方'],
            ['id' => $prefix . 'after_main', 'label' => '内容下方'],
        ];
    }

    /** 只在已授权的演示画布内挂载演示区域。 */
    private static function render_preview_slots($option_id)
    {
        $page = $_GET[self::PREVIEW_PAGE] ?? '';
        if (! is_string($page) || ! isset(self::PAGES[$page]) || ! \Eva::is_builder_preview()) {
            return;
        }

        echo '<template id="eva-demo-builder-slots">';
        foreach (self::slots($page) as $slot) {
            \Eva::builder_slot($slot['id'], $option_id, self::FIELD);
        }
        echo '</template>';

        wp_print_inline_script_tag(<<<'JS'
            (function mountDemoSlots() {
                var template = document.getElementById('eva-demo-builder-slots');
                var content = document.querySelector('main, [role="main"]') || document.getElementById('content') || document.body;
                // 演示使用站点页面作背景，只接管自己挂载的区域。
                ['data-eva-builder-slot', 'data-eva-builder-structure', 'data-eva-builder-module'].forEach(function (attribute) {
                    document.querySelectorAll('[' + attribute + ']').forEach(function (element) {
                        element.removeAttribute(attribute);
                    });
                });
                content.prepend(template.content.firstElementChild);
                content.append(template.content.lastElementChild);
                template.remove();
            }());
            JS
        );
    }
}
