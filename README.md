# mapTool — 地图工具集

一组浏览器中运行的地图素材处理工具，基于 Vite 多页构建。

## 启动

双击 `启动.bat`，会自动安装依赖并打开开发服务器。

或在命令行中：

```bash
npm install      # 首次
npm run dev      # 启动开发服务器
npm run build    # 构建到 dist/
npm run preview  # 预览构建产物
```

## 当前工具

| 工具 | 路径 | 说明 |
| ---- | ---- | ---- |
| 🧩 瓦片图生成器 | `src/tools/tileset/`    | 拖入图片，自动识别或网格切割，批量导出 PNG / ZIP |
| ✂️ 自定义切图   | `src/tools/custom-cut/` | 开发中 |

## 添加新工具

1. 新建目录 `src/tools/<id>/`，至少包含 `index.html`、`main.js`、`style.css`
2. 在 `vite.config.js` 的 `build.rollupOptions.input` 中增加入口
3. 在 `src/shared/tools-registry.js` 的 `tools` 数组中登记一项

工具页面建议复用 `src/shared/base.css` 的设计 token 与公共组件。

## 目录结构

```
mapTool/
├─ index.html                       # 首页（工具选择）
├─ vite.config.js
├─ src/
│  ├─ home/                         # 首页脚本/样式
│  ├─ shared/                       # 共享样式与工具注册表
│  │  ├─ base.css
│  │  └─ tools-registry.js
│  └─ tools/
│     ├─ tileset/
│     └─ custom-cut/
├─ process-sprites.js               # Node 脚本（独立于 web 工具）
└─ 启动.bat
```
