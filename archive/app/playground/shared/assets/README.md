# Design assets

本地静态 UI 素材，随应用一起打包，不依赖外部资源服务。

| Local asset | Use |
| --- | --- |
| `brand-icon.png` | 应用图标与 favicon |
| `minicpm-o5-logo.png` | 桌面端横版品牌标志 |
| `figma-brand.svg` | 助手头像与品牌标记 |
| `figma-orb.png` | 欢迎页与语音可视化 |
| `figma-microphone.svg` | 开始对话按钮 |
| `figma-layout.svg` | 卡片布局导航 |
| `figma-document.svg` | 文档与文本建议 |
| `figma-settings.svg` | 开发者设置 |
| `figma-palette.svg` | 图片建议 |
| `figma-code.svg` | 代码建议 |

单色 SVG 通过 CSS mask 复用，保证选中与默认状态使用同一套几何形状。场景图标使用 Lucide。

文字颜色：主色 `#1f2937`，普通导航 `#495057`，次要文字 `#6c757d`，选中导航 `#1e40af`；标题渐变 `#1f2937` → `#58759d`。首选 Inter 与 MiSans VF，缺失时使用系统 CJK 字体回退；字体文件不随仓库分发。
