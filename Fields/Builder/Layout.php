<?php

namespace Eva\Framework\Builder;

if (!defined('ABSPATH')) {
    exit;
}

/** 布局框架使用普通 Builder 组件和独立的栏位，最多嵌套三层。 */
class Layout
{
    const MAX_DEPTH = 3;

    public static function register()
    {
        self::register_preset('full', '通栏', 'full', [1]);

        $ratios = [
            '1_1' => [1, 1],
            '1_2' => [1, 2],
            '2_1' => [2, 1],
            '1_3' => [1, 3],
            '3_1' => [3, 1],
            '1_1_1' => [1, 1, 1],
        ];
        foreach (['row' => '横向', 'column' => '纵向'] as $axis => $label) {
            foreach ($ratios as $key => $tracks) {
                self::register_preset($axis . '_' . $key, $label . ' ' . implode(':', $tracks), $axis, $tracks);
            }
        }

        self::register_preset('tabs', '标签框架', 'tabs', [1, 1], [
            ['id' => 'tab_1', 'type' => 'text', 'title' => '第一个标签', 'default' => '标签一'],
            ['id' => 'tab_2', 'type' => 'text', 'title' => '第二个标签', 'default' => '标签二'],
        ]);
    }

    private static function register_preset($key, $label, $axis, $tracks, $fields = [])
    {
        \Eva::createBuilderModule('eva_layout_' . $key, [
            'label' => $label,
            'icon' => $axis === 'column' ? 'ri-layout-row-line' : 'ri-layout-column-line',
            'group' => 'eva_layout',
            'fields' => $fields,
            'layout' => [
                'axis' => $axis,
                'tracks' => $tracks,
                'caption' => in_array($axis, ['row', 'column'], true) ? implode(':', $tracks) : $label,
                'maxDepth' => self::MAX_DEPTH,
            ],
            'render' => [self::class, 'render'],
        ]);
    }

    public static function definition($type)
    {
        if (strpos($type, 'eva_layout_') !== 0) {
            return null;
        }
        $layout = \Eva::get_builder_modules()[$type]['layout'] ?? null;
        return is_array($layout) && isset($layout['axis'], $layout['tracks'], $layout['maxDepth']) ? $layout : null;
    }

    /** 区域 ID 由框架实例产生，移动框架时其中的组件随实例保留。 */
    public static function area_ids($item, $layout)
    {
        $uid = sanitize_key($item['uid'] ?? '');
        if ($uid === '') {
            return [];
        }

        $areas = [];
        foreach ($layout['tracks'] as $index => $track) {
            $areas[] = 'eva_layout_' . $uid . '_' . ($index + 1);
        }
        return $areas;
    }

    public static function render($values, $item)
    {
        $layout = self::definition($item['type']);
        $axis = $layout['axis'];
        $areas = self::area_ids($item, $layout);
        $content = $item['_eva_layout_content'] ?? [];
        if (empty($item['_eva_keep_empty_layout_areas'])) {
            $areas = array_filter($areas, static function ($area) use ($content) {
                return trim($content[$area] ?? '') !== '';
            });
        }
        if (!$areas) {
            return '';
        }

        // 空区块和它的轨道一起移除，保留其他区域原本的比例和标签。
        $tracks = array_map(static function ($index) use ($layout) {
            return 'minmax(0,' . absint($layout['tracks'][$index]) . 'fr)';
        }, array_keys($areas));
        $first = array_key_first($areas);
        $html = '<div class="eva-builder-layout eva-builder-layout--' . esc_attr($axis)
            . '" style="--eva-layout-tracks:' . esc_attr(implode(' ', $tracks)) . '">';

        foreach ($areas as $index => $area) {
            $attributes = '';
            if ($axis === 'tabs') {
                $control = 'eva-tab-' . $area;
                $title = $values['tab_' . ($index + 1)] ?? '';
                $title = is_string($title) && $title !== '' ? $title : ($index === 0 ? '标签一' : '标签二');
                $html .= '<input class="eva-builder-layout-tab-choice" type="radio" name="eva-tabs-' . esc_attr($item['uid'])
                    . '" id="' . esc_attr($control) . '"' . checked($index, $first, false) . '>'
                    . '<label class="eva-builder-layout-tab-label" for="' . esc_attr($control) . '">' . esc_html($title) . '</label>';
                $attributes .= ' data-eva-layout-tab="' . esc_attr($control) . '"';
            }
            if (!empty($item['_eva_preview'])) {
                $attributes .= ' data-eva-builder-slot="' . esc_attr($area) . '"';
            }
            $class = !empty($item['_eva_preview']) ? 'eva-builder-layout-area eva-builder-preview-slot' : 'eva-builder-layout-area';
            $html .= '<div class="' . $class . '"' . $attributes . '>'
                . ($content[$area] ?? '') . '</div>';
        }

        return $html . '</div>';
    }
}
