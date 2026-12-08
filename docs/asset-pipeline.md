# 3D 硬件资产规范与新配件接入流程

本文档定义 `3d-pc-builder` 项目的最终 3D 资产目录规范、单文件 GLB 契约，以及后续新增可装机硬件型号（SKU）的标准接入步骤。

---

## 一、目录结构规范

项目内只保留**已完成坐标校准与可动件拆分、可直接上工作台装机交互**的精品模型，统一按 **8 大配件业务域 → 具体型号（SKU）** 组织：

```text
assets/
├── case/<sku>/model.glb         # 机箱
├── motherboard/<sku>/model.glb  # 主板
├── cpu/<sku>/model.glb          # 处理器
├── cooler/<sku>/model.glb       # 散热器
├── memory/<sku>/model.glb       # 内存
├── gpu/<sku>/model.glb          # 显卡
├── storage/<sku>/model.glb      # 存储 (M.2 SSD)
├── psu/<sku>/model.glb          # 电源
└── manifest.json                # 全局资产清单（型号、路径、字节数、SHA-256、来源）
```

> 外部大规模原料库（如 `final-assets/`）不参与运行时加载、不入 Git，仅作为离线挑选和加工新 SKU 的上游原料池。

---

## 二、单文件 `model.glb` 交付契约

每个 SKU 仅对应**一个**自包含的 `model.glb` 文件，需满足以下要求：

1. **单位与坐标**：glTF 标准米制（1 unit = 1 m，运行时统一缩放到毫米）；所有变换矩阵均为有效有限数值，无隐藏包围盒（`bbox`/`bounding`）或零透明度垃圾网格。
2. **贴图与压缩**：
   - 所有贴图必须内嵌在 GLB 内部（不允许外部 URI）。
   - 推荐保留 `KHR_texture_basisu`（KTX2）贴图与 `KHR_mesh_quantization` 顶点量化压缩，兼顾画质与加载体积。
   - 不写入第三方 `asset.copyright` 字段。
3. **可动部件节点命名契约**（工作台交互逻辑按节点名拆分动画和碰撞体）：

| 配件品类 | 必备节点名（精确匹配） | 说明 |
|---|---|---|
| `case` | `case_Side_Glass_Pane/Frame`、`case_Slot_Cover_1..7`、`case_Standoff_0_0..2_2`、`case_Front_Fan/Rotor_1..2`、`case_Rear_Fan/Rotor`、`case_Top_Fan/Rotor_1..3` | 玻璃/金属框侧板、7 片原厂贴图挡板、9 颗铜柱、原厂联力前/后/顶 PBR 风扇及转子 |
| `motherboard` | `AM5_Socket`、`Socket_LoadPlate`、`Socket_Lever`、`Cooler_Bracket_Upper/Lower`、`PCIe_Latch_1`、`M2_Socket_1`、`M2_Q_Latch_1`、`M2_Cover_1`、`DIMM_Clip_A1..B2` | 保留原厂装甲/PCIe/DIMM 主体，拆分原厂可拆 M.2 装甲与校准可动卡扣 |
| `cpu` | （无特殊子节点要求，触点面位于 `y = 0`） | 完整 CPU 封装与触点 |
| `cooler` | `cooler_Heatsink`、`cooler_Coldplate`、`cooler_Crossbar`、`cooler_Fan_1/2`、`cooler_Rotor_1/2`、`cooler_AM5_Rail_1/-1`、`cooler_Wire_Clip_{1,2}_{L,R}` | 散热塔体、底板、双风扇/转子与钢丝扣 |
| `memory` | `ram_Body`、`ram_Contacts` | 散热马甲与带防呆缺口的金手指 |
| `gpu` | `gpu_Rotor_1/2/3`、`gpu_PCB_gold` | 拆分后的原厂三弯叶转子与 PCIe 金手指 |
| `storage` | `ssd_Body_pcb`、`ssd_Body_gold` | M.2 2280 PCB 与金手指 |
| `psu` | （无特殊子节点要求） | 完整电源主体 |

---

## 三、新增可装机配件（SKU）接入步骤

当业务决定上架一款新的可装机硬件（例如新款机箱或显卡）时，按以下 4 步执行：

### 1. 准备与标准化模型
- **从外部原料库加工**（如 `final-assets/models/low/...`）：在 Blender 或离线烘焙脚本（参考 [scripts/bake-part-models.mjs](../scripts/bake-part-models.mjs)）中对齐坐标系与原点、清理辅助包围盒，并按上表契约命名可动节点。
- **自建模型**：在 Blender 中按米制建好模型与命名节点，导出单文件 GLB（确保应用缩放、法线朝外、无相机/灯光混入）。

### 2. 放入对应品类目录
将导出好的单文件放入：
```text
assets/<category>/<sku-slug>/model.glb
```
例如：`assets/gpu/asus-tuf-rtx-5080/model.glb`。

### 3. 注册清单与商品目录
1. 在 [assets/manifest.json](../assets/manifest.json) 中登记该 SKU 的 `category`、`sku`、`name`、`interactive: true`、`model`（`path`、`bytes`、`sha256`）。
2. 在 [server/src/data/parts.json](../server/src/data/parts.json) 中补充该型号的业务参数（名称、品牌、尺寸 `dimensions`、兼容规格 `specs`）。
3. 在 [web/src/three/detailed-models.js](../web/src/three/detailed-models.js)（及按需扩展的型号映射表）中挂载该 `model.glb` URL，并在 [shared/stock-catalogue.js](../shared/stock-catalogue.js) 中开放货架上架。

### 4. 运行自动化验收
执行以下三条命令，全部通过即可提交上线：
```sh
npm run validate:assets   # 校验 GLB 结构、KTX2 贴图头、SHA-256、必备交互节点及无冗余文件
npm test                  # 运行几何边界、缺口射线、装配与接口全量测试
npm run build             # 验证前端 Vite 生产构建
```
