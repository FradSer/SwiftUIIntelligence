# SwiftUIIntelligence

[English](README.md) | **简体中文**

模型回复就是普通 Markdown，在图表、控件或图片有帮助的地方加入 JSX 和 JavaScript。本仓库把这样一条回复变成两种表达同一件事的结果：

- **text**：面向所有读者、设备和日志的 Markdown。
- **program**：一个 JavaScript 函数。客户端在封闭的 JavaScriptCore 引擎里运行它，并用原生 SwiftUI 绘制。没有 HTML，也没有 Web View。

```jsx
<script>
const [people, setPeople] = useState(4)
const share = 80 / people
</script>

Split between {people}, each person pays **${num(share)}**.

<stepper label="People" min={1} max={20} value={people} onChange={setPeople} />
<stat label="Per person" value={share} unit="$" />
<button onClick={() => send(`Split $80 between ${people} people.`)}>Use this split</button>
```

设计遵循 [How we built Intelligent UI](https://openai.com/index/how-we-built-intelligent-ui/) 和 [RayNeoHQ/xiaolei-next#168](https://github.com/RayNeoHQ/xiaolei-next/pull/168)。编译器和 TypeScript 运行时导入自该 PR 中以 MIT 许可发布的 `intelligent-ui` 包，详见[第三方声明](#第三方声明)。

## 界面截图

来自示例 App 的 iPhone 18 Pro 模拟器截图（默认深色外观）：

| 升级成本 | 房贷测算（参考线） | 笔记本对比（富表格） |
| --- | --- | --- |
| ![升级成本：Markdown 表格与来源标签](docs/screenshots/upgrade.png) | ![房贷测算：ReferenceLine 预算线与 send() 草稿按钮](docs/screenshots/mortgage-chart.png) | ![笔记本对比：可排序筛选与徽章/进度条单元格](docs/screenshots/laptops.png) |

| 成本卡片 | 京都一日路线 | 分数段分布 |
| --- | --- | --- |
| ![成本卡片：横向条形图与大号统计值](docs/screenshots/upgrade-card.png) | ![MapKit 路线、Liquid Glass 胶囊与时间轴](docs/screenshots/kyoto.png) | ![自动分箱直方图、参考区间、目标线与环形进度](docs/screenshots/scores.png) |

| 太阳轨迹 | 西语卡片 | API 延迟与 SLA |
| --- | --- | --- |
| ![SVG clipPath、symbol 复用、阴影与中文标签](docs/screenshots/solar.png) | ![Liquid Glass 翻转学习卡片](docs/screenshots/flashcards.png) | ![混合柱线图、Liquid Glass SLA 胶囊与 KPI 卡片](docs/screenshots/latency.png) |

| 示例目录 | Sunset | Bagel batch |
| --- | --- | --- |
| ![已编译演示回复目录](docs/screenshots/catalogue.png) | ![绑定状态的 SVG 插画](docs/screenshots/sunset.png) | ![Stepper、实时 Markdown 表格与展开项](docs/screenshots/bagels.png) |

| Office hours | 浅色外观 | 浅色目录 |
| --- | --- | --- |
| ![时间滑块与 Liquid Glass 卡片](docs/screenshots/zones.png) | ![浅色外观下的升级成本](docs/screenshots/upgrade-light.png) | ![浅色外观下的示例目录](docs/screenshots/catalogue-light.png) |

## 仓库结构

| 路径 | 内容 |
| --- | --- |
| `compiler/` | 服务端/宿主使用的 TypeScript：读取回复并生成程序（`compile`）、导出 `interfaceGuide`，以及在 QuickJS 中运行程序以得到文字和图片描述 |
| `runtime/` | 可在任意 JavaScript 引擎中运行的 TypeScript：hooks、组件、限制、已保存状态、文字和小屏行 |
| `Sources/SwiftUIIntelligence` | Swift 核心：`InterfaceDocument`、`InterfaceSession`、`Engine`（JavaScriptCore）、节点、行、音调、`InterfaceGuide` 以及打包的运行时 |
| `Sources/SwiftUIIntelligenceViews` | iOS 26 / macOS 26 的 SwiftUI 视图：共享 Liquid Glass 表面（卡片、胶囊标签、折叠行、按钮、输入框、图片占位）、图表、表格、绘图、地图、RealityKit 场景和音频 |
| `Sources/SwiftUIIntelligenceChecks` | 在 JavaScriptCore 中回放 Node 录制的回复和事件，包括不会终止的程序 |
| `Example/SwiftUIIntelligenceDemo` | iOS 示例 App：深色优先、带环境柔光与玻璃质感外框的 ChatGPT 风格聊天外壳，承载已编译演示回复、目录面板与流式预览 |
| `scripts/bundle.ts` | 把运行时和模型指南写入 `Sources/SwiftUIIntelligence/Resources` |
| `scripts/compile-demos.ts` | 把 `tests/demos/*.md` 编译为示例 App 的 `demos.json` |
| `scripts/test-package.sh` | 检查生成文件，并运行 Node、Swift 和 JavaScriptCore 一致性测试 |
| `tests/` | Node 测试、演示回复和 Swift Testing 测试套件 |

## 环境要求

- Swift 6.2、Xcode 27、iOS 26 或 macOS 26。
- Node 24 或更新版本，用于 TypeScript 编译器/运行时和测试。
- 运行 Node 测试或打包前先执行 `npm ci`。

## 在宿主或服务端使用

```ts
import { readFileSync } from "node:fs";
import { Code, compile, engine, interfaceGuide, programVersion } from "swiftui-intelligence";
import { engineFile } from "swiftui-intelligence/engine";

const pages = await engine(await WebAssembly.compile(readFileSync(engineFile))); // Once.

const { text, program } = compile(reply);
const page = pages({ locale: "en-US", timeZone: "Asia/Shanghai" });
const drawn = program && (await page.draw(program));
page.close();
```

- 仅当这一轮的读者能绘制界面时，才把 `interfaceGuide` 加入模型指令。
- `drawn.text` 是回复的文字版本，包含初始值。`drawn.queries` 是图片描述；宿主负责搜索图片并决定图片来源。
- 当客户端支持 `programVersion` 且 `drawn.isInterface` 为真时，在文字旁发送 `{ version: programVersion, program, images }`。所有客户端都能使用文字。
- 程序失败或超限时 `draw` 不返回结果。`compile` 仍会返回回复的文字，无法计算的值显示为 "—"。
- 无论客户端是否绘制界面，都要编译每条回复：模型可能重复对话前文中的标记。纯文字回复保留每一个字符。
- 回复仍在到达时，用同一个 `new Code()` 对其各个版本调用 `compile(received, true, code)`，并在同一个 `page` 上绘制。
- 传输时 `program` 保持在 64,000 字符以内。宿主代理应代取图片字节，使客户端不直接访问图片站点。

## 在客户端使用

```swift
import SwiftUIIntelligence
import SwiftUIIntelligenceViews
import SwiftUI

let document = try JSONDecoder().decode(InterfaceDocument.self, from: data)
let session = InterfaceSession(document) // One for each reply.

struct ReplyView: View {
    let text: String
    let session: InterfaceSession
    @Binding var draft: String

    var body: some View {
        if session.phase == .running {
            InterfaceView(session, send: { draft = $0 }, picture: { query in
                try await host.picture(query) // The host loads picture bytes.
            }) { markdown, _ in
                Text(LocalizedStringKey(markdown))
            }
        } else {
            Text(LocalizedStringKey(text))
        }
    }
}
```

- 其他版本的文档没有 `program`，其 session 会立即进入失败状态；继续在旁边显示文字即可。
- `InterfaceGuide.text` 是由 `compiler/guide.ts` 生成的模型指南；宿主或端侧模型需要 Swift 中的指令时使用它。
- 把更长的回复版本传给 `session.show(_:isGrowing:)`。回复增长时，用户修改的值和每个部件的身份保持不变。
- `session.saved` 保存修改后的值（JSON）。在 `didChange` 报告变化时保存它，并传给下一个 session，回复会按用户离开时的状态打开。
- `send` 接收程序交给用户的文字。把它放进用户可编辑的草稿中；内容由模型生成，绝不能自动提交。
- `picture` 根据描述返回图片。来源由宿主决定；返回 `nil` 时显示描述占位符。
- 宿主负责绘制 Markdown 并决定链接行为。`InterfaceView` 通过 `words` 闭包接收每个 Markdown 片段。
- `readings()` 以 Markdown 文字和 `InterfaceLine`（单元格、进度、标记）形式返回当前值，用于眼镜等文字加条形的小屏。

## 语言

[`compiler/guide.ts`](compiler/guide.ts) 以模型看到的措辞定义了完整语言：Markdown、段落之间的 JSX，以及共享同一作用域的 `<script>` 块中的 JavaScript。Hooks 与 React 一致（`useState`、`useEffect`、`useMemo`、`useRef`、定时器），回复也可以声明自己的组件。

- **能读懂模型实际写出的内容。** HTML 标签和常见组件库名称会映射到原生组件（`<select>`、`<Switch>`、`<CardTitle>`、`<dialog>`）。标签可以像 HTML 一样不闭合。控件旁的标签用于命名，按钮与前面的文字共享一行。`style` 保留原生布局能表达的方向、间距、对齐、列数、颜色和尺寸；class 名无效。
- **失败是局部的。** 无法解析的脚本只丢弃它自己的语句。无法计算的值显示 "—"，绝不会变成 0 或 "no"。失败的处理函数保留之前的结果。代码块和公式花括号保持原样。
- **每次变化都会重新运行脚本**，像组件函数体一样自上而下执行。脚本中每次结果相同的常量在多次运行间保持同一对象（见 `compiler/constants.ts`）；状态按组件位置和变量名保持其值。
- **数字在各处读法一致。** 数值最多显示两位小数；控件最多四位；表格按回复写入的内容显示。除非回复自行格式化，数字使用英文格式。
- **默认值。** 整数 stepper 步长为 1。`unit="%"` 的 progress 最大值为 100。多系列或超过七片的饼图会变为条形图。
- **组件。** 布局（`row`、`grid`、`card`、`details`、`tabs`、`list`、`sheet`、`popover`、`menu`）、数值（`text`、`stat`、`progress`、`badge`、`icon`）、表格、图表（`bar`、`line`、`area`、`point`、`pie`）、控件（`button`、`slider`、`stepper`、`toggle`、`picker`、`date`、`input`）、图片（`image query="…"`、`gallery`，只写描述，不写地址）、地图、SVG 风格绘图、绑定 3D 场景，以及通过 `play(...)` 播放音调。
- **禁止** imports、网络、存储、`eval`、`alert()` 或 HTML canvas。

### 回复到达过程中

预览只显示已经完整的部分，并且只增不减。未闭合的标签按已闭合处理，未闭合的 Markdown 标记补上结尾；一条语句完成后立即生效，因此后续内容仍在生成时用户就能操作控件。示例 App 的 Streaming 界面把同一条回复的 17 个编译版本送入同一个 session 来展示这一点。

## 运行时与限制

`runtime/index.ts` 让同一个程序在 Apple 设备的 JavaScriptCore、服务端作为 WebAssembly 运行的 QuickJS，以及测试中的 V8 中表现一致。程序启动前运行时先封闭引擎：只保留语言值和指南中的辅助函数名，冻结共享对象，且只输出 JSON patch。

运行时强制执行每次运行的限额，并回滚超限的事件：

| 限制 | 值 |
| --- | --- |
| 程序启动 | 2,000,000 步、8,000,000 项与字符、1.5 秒 |
| 用户事件 | 同上，1 秒 |
| 定时器 | 500,000 步、2,000,000 项与字符、0.25 秒，最多同时 200 个 |
| 部件数与深度 | 3,000、24 |
| 单个字符串与任意字符串 | 20,000、200,000 字符 |
| 图表、表格、绘图 | 2,000 点、6,000 单元格、1,500 图形 |
| 声音 | 500 个音调、60 秒 |
| 草稿与保存值 | 4,000、32,000 字符 |
| 服务端内存与栈 | 32 MB、256 KB |

设备上程序在主线程之外的自有队列运行。如果引擎 4 秒内没有响应，session 回退到回复文字（或停留在文字上）。当 `runtime.json` 或 `guide.txt` 与 TypeScript 源不一致时 `scripts/bundle.ts --check` 会失败；修改 `runtime/` 后运行 `npm run bundle`。

## 示例 App

```sh
npm ci
npm run demos                 # refresh Example/SwiftUIIntelligenceDemo/demos.json
./scripts/run-simulator.sh    # build, boot a simulator and open the default demo (upgrade)
./scripts/run-simulator.sh --demo bagels
./scripts/run-simulator.sh --demo upgrade --scroll-bottom
./scripts/run-simulator.sh --catalogue
./scripts/run-simulator.sh --stream
./scripts/run-simulator.sh --demo zones --appearance light
```

App 是一个紧凑、深色优先的 ChatGPT 风格聊天外壳：平静的画布铺一层柔和环境色光，顶部为不透明遮罩与玻璃圆形按钮，下面是玻璃提问气泡、原生绘制的已编译回复、位于底部渐隐层上的悬浮玻璃输入栏，以及沿用同一背景的玻璃目录面板，用于切换 `tests/demos/` 中十八条已编译回复或流式预览。Liquid Glass 也贯穿回复渲染层：卡片、徽章与来源标签、控件、折叠行、输入框和图片占位都使用原生玻璃表面，并在「降低透明度」时回退。默认演示 `upgrade` 是一段中文 iPad 升级成本回答，包含 Markdown 表格、来源标签、带淡色的 Liquid Glass 卡片、横向条形行、大号统计值和可切换开关。点击控件会更新绑定到它的图表、绘图、表格或文字；调用 `send(...)` 的按钮只会填充输入栏草稿，不会自动发送。顶栏可切换深色与浅色外观。示例中的宿主 Markdown 渲染器支持标题、段落、列表、引用、代码块、表格与行内样式；真实 App 应通过 `InterfaceView` 的 `words` 闭包传入自己的 Markdown 视图（例如 swift-markdown-ui）。

启动参数：`--demo <id>`（`upgrade`、`mortgage`、`laptops`、`kyoto`、`scores`、`solar`、`flashcards`、`latency`、`bagels`、`clap`、`diff`、`launch`、`runs`、`stars`、`sunset`、`watch`、`weather`、`zones`）、`--stream`、`--appearance light|dark`、`--catalogue` 和 `--scroll-bottom`。

## 验证

```sh
npm ci
./scripts/test-package.sh
npm run eval
```

脚本检查 `runtime.json`、`guide.txt` 和 `demos.json` 是否为最新，并运行：

- 96 个 Node 测试，覆盖编译器（含 TypeScript 语法擦除、Recharts/React 外壳与 `<timeline>`/`<steps>`/`<statcard>` 别名、长脚本流式前瞻与 `createStreamCompiler`）、运行时、图表参考线/直方图、富单元格表格、SVG `clipPath`/`use`/阴影、已保存状态、沙箱、QuickJS 服务端引擎与 28 条泛化语料；
- 31 个 Swift Testing 测试（6 个套件），覆盖 `InterfaceDocument`、`InterfaceSession`（含 `contextSummary` 与看门狗恢复）、`InterfaceNode` 扩展、行、音调和 `InterfaceGuide`；
- 109 条编译回复、828 个回放的用户事件和 44 个不会终止的程序，在 JavaScriptCore 中逐部件、逐行与 Node/QuickJS 录制结果比较。

`npm run eval` 运行离线泛化评测器（`scripts/eval.ts`），也支持 `--input /path/to/responses.jsonl` 对任意外部模型输出打分（仓库内不包含网络请求或密钥代码）。

示例 App 已通过 `xcodebuild`（`generic/platform=iOS Simulator`）构建，并在 iPhone 18 Pro（iOS 27.3）模拟器上实拍检查了 `upgrade`、`mortgage`、`mortgage-chart`、`laptops`、`kyoto`、`scores`、`solar`、`flashcards`、`latency` 与 `catalogue`。这些检查不覆盖真机音频播放、VoiceOver、RTL 布局、图片代理与真实模型在线生成。

## 不支持

- HTML、CSS 布局或 Web View。JSX 只映射到有界的原生组件集合。
- 生成程序中的 imports、网络、文件、凭据、`eval`、cookie 或存储。
- 由模型写入的图片 URL。图片是描述，由宿主解析并加载；客户端只通过宿主的 `picture` 闭包接收字节。
- 自动发送 `send(...)` 草稿；只有用户才能发送。
- 任意 Swift 代码执行。

## 第三方声明

编译器、运行时、Swift 引擎和 SwiftUI 视图改编自 [RayNeoHQ/xiaolei-next#168](https://github.com/RayNeoHQ/xiaolei-next/pull/168) 中以 MIT 许可发布的 `intelligent-ui` 包，版权所有 (c) 2026 Intelligent UI contributors。完整许可文本见 [`third_party/IntelligentUI-LICENSE`](third_party/IntelligentUI-LICENSE)，摘要见 [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md)。源设计参见 [OpenAI: How we built Intelligent UI](https://openai.com/index/how-we-built-intelligent-ui/)。

## 许可

本仓库其余部分不提供许可，为私有代码，除上述第三方许可外不授予任何权利。
