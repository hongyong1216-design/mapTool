/**
 * 工具注册表
 *
 * 添加新工具的步骤：
 *   1. 在 src/tools/<id>/ 下创建 index.html + main.js + style.css
 *   2. 在 vite.config.js 的 build.rollupOptions.input 中加入对应入口
 *   3. 在下面的 tools 数组里增加一项
 *
 * 字段说明：
 *   id          — 唯一标识，建议与目录名一致
 *   name        — 显示名
 *   description — 一句话简介
 *   icon        — emoji 或字符图标
 *   href        — 从首页跳转的相对路径
 *   status      — 'ready' | 'beta' | 'wip'（用于卡片角标）
 */
export const tools = [
  {
    id: 'tileset',
    name: '瓦片图生成器',
    description: '拖入图片，智能识别或网格切割，批量输出 PNG / ZIP',
    icon: '🧩',
    href: './src/tools/tileset/index.html',
    status: 'ready',
  },
  {
    id: 'custom-cut',
    name: '自定义切图',
    description: '框选正方形区域，切成 8×8 / 32×32 / 128×128 网格',
    icon: '✂️',
    href: './src/tools/custom-cut/index.html',
    status: 'ready',
  },
]

export const statusLabels = {
  ready: { text: '可用',   color: 'var(--success)' },
  beta:  { text: 'Beta',  color: 'var(--warning)' },
  wip:   { text: '开发中', color: 'var(--text-muted)' },
}
