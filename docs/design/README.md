# 媒体浏览界面

下载队列最先显示封面和片名。同一行从左到右是封面、片名与进度、任务状态、操作。解析入口在内容区顶部，筛选与搜索紧靠队列，底部常驻状态栏。浅色和深色采用相同的信息层级。

## 组件规范

| 项目 | 规范 |
| --- | --- |
| 内容面、辅助面 | 浅色 `#FFFFFF`、`#F2F3F6`，深色 `#202126`、`#2A2B31` |
| 主文字、次文字 | 浅色 `#20222A`、`#565C69`，深色 `#F2F2F4`、`#B7BAC5` |
| 平台主按钮 | B站 `#B92D5A`，YouTube `#BD1833`，抖音 `#076B67`，文字为白色 |
| 字体 | macOS 系统字体和苹方，其他系统使用现有中文备用字体。页标题 24 px，媒体标题 14 px / 20 px，辅助信息 12 px |
| 封面 | 主列表 128 × 72 px，窗口宽度不超过 980 px 时 112 × 63 px，合集子项宽 88 px。图片缺失时显示占位图标 |
| 外壳和间距 | 侧栏宽 204 px，内容区水平留白 20–32 px。macOS 保留系统标题栏按钮与侧栏磨砂。Windows、Linux 和减少透明度模式采用实底 |
| 控件 | 链接输入高 44 px。按钮、输入框和分段控件用 10–12 px 圆角，弹窗用 20 px 圆角。键盘焦点用 2 px 描边，次要行操作在悬停和键盘进入时显示 |
| 下载队列操作栏 | 各行预留同宽操作栏。已完成视频悬停或键盘聚焦时显示带视频文件图标的“转换格式”文字按钮和其余操作。图标按钮 28 px，间距 2 px，操作栏与状态列至少间隔 12 px。 |
| 运动 | 平台切换淡变 160 ms。系统启用减少动态效果时，平台和内容立即切换 |

## 可编辑样张

样张用实际渲染器和本地固定内容构建。改配色和尺寸从[共享样式](../../src/renderer/src/index.css)开始，改控件状态用[公共组件](../../src/renderer/src/components/ui.tsx)，改示例条目用[桌面样张数据](../../scripts/ui-fixture.cjs)。封面取自仓库现有的队列和解析截图。 [队列截图](../screenshots/queue.png) · [解析截图](../screenshots/select.png)

```sh
npm run build
./node_modules/.bin/electron scripts/ui-check.cjs --screenshots out/ui-review
```

桌面脚本加载构建后的 Electron 界面和正式 preload，通过本地固定响应检查交互。样张输出包含队列、解析、解析记录和设置，覆盖浅色、深色以及 900 × 600 和 1100 × 760 两种窗口尺寸。

[浅色队列](screenshots/queue-light.png) · [深色队列](screenshots/queue-dark-900.png) · [解析结果](screenshots/selection-light-900.png)

[已完成任务悬停样张 · 浅色](screenshots/queue-actions-light.png) · [深色窄窗口](screenshots/queue-actions-dark-900.png)

## 验收记录

2026-11-30 在 Apple M5 Pro、macOS 27.2.1、Electron 45.1.0 上执行。

| 检查 | 结果 |
| --- | --- |
| 类型、全量测试、覆盖率、构建 | 类型检查通过，3,867 项通过，4 项因平台跳过。语句、分支、函数、行覆盖率分别为 99.24%、98.01%、99.44%、99.67%，Electron 构建通过 |
| macOS 桌面交互 | 两档窗口尺寸、浅深色、三平台入口、输入保留、合集展开、搜索、单项暂停、解析、订阅、记录、设置、Tab 焦点及辅助功能状态均通过 |
| 队列滚动 | 60 Hz，改版前后各 5 次，每次 300 条任务、每秒更新进度。帧间隔 P95 的中位数从 17.0 ms 到 17.2 ms，增加 1.2%，通过 33.4 ms 和 10% 增幅门槛 |
| Windows 实机 | 待验收。用当前 Electron 验证了 Windows 侧栏实底样式。按平台跳过了 DPAPI 解密，以及 Windows 更新脚本的静默安装、启动器退出后继续安装、安装器失败后记录退出码并重启 |
| Linux 实机 | 待验收。用当前 Electron 验证了 Linux 侧栏实底样式。本机 Docker 当前没有可连接的 Linux 端点 |

性能脚本的输入为改版前保存的渲染器构建和当前构建。两份构建用相同数据、输入和显示刷新率，默认窗口为 1100 × 760。`--refresh 60` 校验显示器，`--baseline-p95` 校验相对门槛。测试结束后显示器已恢复到原先的 120 Hz 模式。

```sh
npm run typecheck
npm run test:coverage -- --coverage.reportsDirectory=coverage/ui-review
./node_modules/.bin/electron-vite build
./node_modules/.bin/electron scripts/ui-check.cjs --perf --refresh 60 --renderer "$baseline_renderer"
./node_modules/.bin/electron scripts/ui-check.cjs --perf --refresh 60 --baseline-p95 17.0
```

本次本地日志位于 `out/ui-review/logs/`，包括 `verify.log`、`smoke.log`、`perf-before.json`、`perf-after.json` 和 `display-restored.log`。
