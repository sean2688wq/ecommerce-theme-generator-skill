# 电商主题生成skill

面向 Codex 的电商商品图与详情页制作技能，当前版本为 **V4.0.1**。输入商品原图、目标市场和已核实的资料，可以生成分镜、图内文案、独立场景和可编辑的商品图，并逐张核对 Logo、包装标签和营销文字。

## 版本记录

- **V4.0.1**　质检报告新增 diffBounds，可直接定位整张 PNG 和各保护区内的像素差异。

## 快速开始

将仓库克隆到 Codex 的用户级技能目录，目录名使用 `ecommerce-visual-copywriting`。

```sh
git clone https://github.com/sean2688wq/ecommerce-theme-generator-skill.git "${CODEX_HOME:-$HOME/.codex}/skills/ecommerce-visual-copywriting"
```

已有同名技能时先备份并比较差异，避免覆盖本地修改。在新对话中输入 `$ecommerce-visual-copywriting` 调用。

> $ecommerce-visual-copywriting 用我提供的泵装沐浴露原图，面向新加坡市场制作 3 张英文主图和 3 张详情图。保留原瓶、Logo 和双语包装文字。先给我 1 张主图和 1 张详情样图，附上原图局部对照。

首次制作新风格套图默认先打样。明确要求一次完成时，内部打样和检查后继续。已有认可样图时，可以指定只换场景或重排文字。

## 制作流程

1. 按 SKU 核对款式、容量、配色、视角与包装版本。素材来源和商业使用权限分别记录。
2. 根据原件安排构图。需要新场景时，只生成留有商品和文字空间的空景。
3. 在本地放置原始商品图，分开保存背景、商品、阴影和文字图层。保留分层 SVG、PNG 和排版清单。
4. 对照锁定的素材和布局检查导出的 PNG，核对保护区、透明边缘和同视角图片。质检报告中的 `diffBounds` 会标出整图及各保护区内的最小差异矩形，便于定位 Logo 或标签的变化。新增文案使用整图和分区 OCR 复核。
5. 定向修复出现问题的图层。通过、待复核、失败、概念稿及待授权素材分别管理。

像素检查需要可信原图和已确认的布局。它能检测偏离基准的变化，无法独立证明素材真伪、授权范围或未经核实的新视角。生成的图片不会自动上架。

## 运行环境

| 任务 | 所需条件 |
|---|---|
| 文案计数和终稿扫描 | Python 3 |
| 图层组装、像素检查与恢复 | Node.js 与 `sharp`、`pngjs`。优先复用 Codex 本地运行库 |
| 文字识别 | 随附的 `vision.swift` 需要 macOS、Swift 和 Vision。其他环境可接入等效的本地 OCR |
| 独立背景 | 可用的内置生图能力，或提供已核准的背景素材 |

仅做策划和文案时无需配置图像工具。若本地缺少 Node.js 依赖，可在单独的项目目录安装 `sharp` 和 `pngjs` 并通过 `NODE_PATH` 为当前命令指定模块目录。缺少验证能力时应标明待复核。

## 文件导航

- [中文技能入口](SKILL.md) · [English instructions](SKILL.en.md)
- [生产清单、命令和验收规则](references/production.md)
- [设计交付模板](references/output-contracts.md) · [使用示例](examples/README.md)
- [合成与检查工具](scripts/studio.cjs) · [macOS OCR](scripts/vision.swift)

## 来源与许可

本仓库是基于 [feichanggege/ecommerce-visual-copywriting-skill 的 V3.0 快照](https://github.com/feichanggege/ecommerce-visual-copywriting-skill/tree/002b9f0f8ea1857c0c9b871192600efce5d4bfcc) 开发的独立增强版。沿用 [MIT 许可证](LICENSE) 并保留原版权声明。V4.0 新增分层制作、原图保护、像素比对和 OCR 复核流程。商品照片、品牌商标和字体的使用权限需要单独核实。
