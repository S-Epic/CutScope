# CutScope

CutScope 把 Python 项目的导入关系画成依赖图，用均匀最稀疏割寻找模块边界。选中一个文件，就能查看它依赖哪些文件、哪些导入会跨组，以及对应的源码行。你也可以调整分组，比较跨组边权、文件对数和稀疏度。

以默认的 pyjson5 为例。单独划出一个文件只切断 1 条依赖，得分为 1/7。将命令行工具和解析库分开，虽然切断 2 条依赖，却能分开 16 对文件，得分降至 2/16。程序穷举了 127 种不同划分，确认 4 比 4 是这张图的最优方案。

![CutScope 工作台中的 pyjson5 依赖图与推荐分组](docs/workspace.png)

[项目展示](把一张图分为两组%20项目展示.html) · [交互数学讲义](math-guide.html) · [课程答辩材料](defense/)

## 1. 快速启动

需要 **Python 3.10 或更高版本**和现代浏览器。后端仅使用 Python 标准库，前端使用原生 JavaScript，并内置只读源码查看器。默认示例可以离线使用，无需安装 Node.js、Python 扩展包或配置 GitHub 令牌。

```sh
git clone https://github.com/S-Epic/CutScope.git
cd CutScope
python -B -u app/app.py --open
```

- **Windows** 也可双击根目录的 [START-WINDOWS.bat](START-WINDOWS.bat)，或将上面的 `python` 换成 `py -3`。
- **macOS 和 Linux** 如需指定 Python 3，请使用 `python3 -B -u app/app.py --open`。
- 服务只监听本机，优先使用 [127.0.0.1:8765](http://127.0.0.1:8765/)。端口被占用时，以终端输出的地址为准。用 `--port 8877` 指定其他端口，按 `Ctrl+C` 退出。

工作台需要本机服务。下载仓库后，项目展示和交互数学讲义两个 HTML 文件也可以直接用浏览器打开。

### 首次使用

默认载入 pyjson5 的 8 个文件和 8 条有向依赖。点“方案对比”切换最小割、推荐方案和均衡方案。点“依赖明细”核对导入和调用，点“最优性验证”查看路径下界。要分析自己的仓库，点“新建分析”，选择本地文件夹或填写公开的 GitHub 仓库地址。

### 从一条依赖追到函数定义

1. 在“依赖明细”中找到 `tool.py → lib.py`，点击 **L32**。右侧打开 `tool.py` 的完整源码，橙色标出 `from . import lib`。点图上的连线，或“依赖矩阵”里的有色单元格，也能打开这条依赖。
2. 在“调用与引用”中点 `lib.loads()`。第 137、138 行的两处调用会以紫色标出。在“所在函数或类”中点 `main`，可以回到调用者的定义。
3. 点击代码中高亮的 `lib.loads` 或 `lib.dumps`，跳到 `lib.py` 第 74 或 261 行的函数定义。点顶部“导入方”返回刚才的阅读位置。用右上角的箭头可以按当前筛选顺序切换依赖。

![右侧源码审查窗口中的调用、所在函数及目标定义](docs/source-review.png)

**查看外部导入。** 在“外部导入”中搜索 `sys.exit`，可以定位当前文件的导入和使用位置。标准库、第三方包、范围外的模块和未解析的导入不计入跨组边权。CutScope 不会额外下载外部软件包的源码。调用与引用来自静态分析，动态导入、星号导入和间接调用可能无法追踪。调用次数不改变依赖权重。

**试调分组。** 将指针移到文件旁的移组箭头上，先看跨组边权的变化和调整后的稀疏度，再点箭头移动文件。“依赖矩阵”的每一行代表导入方，每一列代表被导入方，橙色表示跨组依赖。顶部的月亮或太阳按钮可切换深浅主题。

| 快捷键 | 用途 |
|---|---|
| `Ctrl + K` | 在当前分析范围查找文件、函数和类 |
| `Ctrl + F` | 在打开的源码文件中查找文本 |
| `Ctrl + Alt + G` | 跳转到指定行 |
| `Ctrl + Z` / `Ctrl + Shift + Z` | 撤销或重做分组调整 |
| `Esc` | 关闭当前搜索框或面板 |

在 macOS 上可用 `Command` 代替 `Ctrl`。完整源码仅供当前分析查看。浏览器的分析历史和导出的 JSON、CSV 均不包含源码或导入语句摘录。从历史记录恢复后，重新分析项目即可查看代码。

### 可选的本地演示仓库

CutScope 自带 pyjson5 离线快照。若希望从本地工作目录载入三个示例，可在 CutScope 根目录执行以下命令，将第三方项目克隆到同级的 `演示仓库` 文件夹。已有对应版本的目录可以跳过。CutScope 只解析源码，不运行这些项目。

```sh
git clone --depth 1 --branch v0.9.28 https://github.com/dpranke/pyjson5.git "../演示仓库/pyjson5"
git clone https://github.com/yaml/pyyaml.git "../演示仓库/pyyaml"
git -C "../演示仓库/pyyaml" switch --detach a93e028b5f193cbd80e188f983fa2ff8d30c02f2
git clone --depth 1 --branch v7.7.1 https://github.com/piskvorky/smart_open.git "../演示仓库/smart_open"
```

用“演示项目”直接选择仓库。手动导入时，在“新建分析”中点击“本地文件夹”，选择下表的外层仓库根目录，程序会自动填写项目内目录。下表中的链接指向相应版本的源代码。

| 选择的文件夹 | 项目内目录 | 只分析最大连通分量 | 分析文件 | 有向依赖 | 推荐结果 |
|---|---|---|---:|---:|---|
| [pyjson5](https://github.com/dpranke/pyjson5/tree/1b6c1e129e8281b2a703c77b31f89a0cf470f39e)（默认） | `json5` | 不勾选 | 8 | 8 | 4 比 4，穷举最优，2/16 = 0.1250 |
| [pyyaml](https://github.com/yaml/pyyaml/tree/a93e028b5f193cbd80e188f983fa2ff8d30c02f2) | `lib/yaml` | 不勾选 | 17 | 42 | 穷举最优，2/16 = 0.1250 |
| [smart_open](https://github.com/piskvorky/smart_open/tree/b1ca627070886feb2070e8c4c565b57ff8187f84) | `smart_open` | 不勾选 | 18 | 27 | 6 比 12，穷举最优，2/72 ≈ 0.0278 |

**PyYAML 适合比较不同约束下的划分。** 选中“仅跨组”，可以看到 `loader.py` 第 4 行导入 `reader.py`，而 `reader.py` 第 20 行又导入 `error.py`。穷举 65,535 种划分后，推荐将 `reader.py` 单独分出。进入“方案对比”并采用均衡对照，两组变成 8 和 9 个文件，跨组边权从 2 变为 13，得分为 13/72 ≈ 0.1806。点“恢复推荐”可返回原分组。[核对所用提交 a93e028b5](https://github.com/yaml/pyyaml/tree/a93e028b5f193cbd80e188f983fa2ff8d30c02f2/lib/yaml)

**pyjson5 适合比较最小割与均匀最稀疏割。** 本地克隆固定在 [v0.9.28](https://github.com/dpranke/pyjson5/tree/1b6c1e129e8281b2a703c77b31f89a0cf470f39e/json5)。选择外层仓库 `pyjson5`，分析范围是 `json5`，保留全部 8 个文件。切换到其他版本可能改变依赖图和最优划分。

1. **先看推荐。** 程序穷举 127 种不重复的划分，得到唯一的最优割（不计两组互换）。命令行相关的 `__main__.py`、`arg_parser.py`、`host.py`、`tool.py` 在一组，库接口及解析相关的 `__init__.py`、`lib.py`、`parser.py`、`version.py` 在另一组。没有施加均衡约束。
2. **核对跨组依赖。** 勾选“仅跨组”，在“依赖明细”中查看 [tool.py 第 32 和 34 行](https://github.com/dpranke/pyjson5/blob/1b6c1e129e8281b2a703c77b31f89a0cf470f39e/json5/tool.py#L32-L34)。它分别导入 `lib.py` 和 `version.py`，跨组边权为 2，分开 16 对文件，稀疏度为 2/16 = 0.1250。
3. **试一次最小割。** 在“方案对比”中采用“最小割 · `__main__.py`”，单独分出 `__main__.py`。此时只有 1 条跨组依赖，却只分开了 7 对文件，稀疏度升至 1/7 ≈ 0.1429。点“恢复推荐”回到 4 比 4。多切 1 条边能多分开 9 对文件，平均代价反而下降。

**smart_open 展示了三种不同的划分目标。** 仓库固定在 [v7.7.1](https://github.com/piskvorky/smart_open/tree/b1ca627070886feb2070e8c4c565b57ff8187f84/smart_open)。外层仓库有 62 个 Python 文件。选外层 `smart_open` 文件夹，将分析范围设为内层的 `smart_open`，即可比较同一张 18 个文件、27 条有向依赖的连通图。无需勾选“只分析最大连通分量”。

点“演示项目”中的 `piskvorky/smart_open`，打开“方案对比”，按下表依次点“采用方案”。也可以勾选“仅跨组”，观察橙色虚线如何变化。

| 方案 | 文件数 | 跨组边权 | 跨组文件对 | 稀疏度 |
|---|---|---:|---:|---:|
| 最小割，单独分出 `ftp.py` | 1 比 17 | 1 | 17 | 1/17 ≈ 0.0588 |
| 推荐的均匀最稀疏割 | 6 比 12 | 2 | 72 | 2/72 ≈ 0.0278 |
| 均衡对照，两组文件数相同 | 9 比 9 | 5 | 81 | 5/81 ≈ 0.0617 |

**现场讲解。** 单独分出 [ftp.py](https://github.com/piskvorky/smart_open/blob/b1ca627070886feb2070e8c4c565b57ff8187f84/smart_open/ftp.py#L14) 只切断一条依赖。改成 6 比 12 后，多切断一条依赖，却多分开 55 对文件。再改成 9 比 9，只多分开 9 对文件，跨组边权却从 2 增到 5。所以平均代价最低的是 6 比 12。固定一个文件所在的组，穷举 2¹⁷ − 1 = 131,071 种划分，确认这个最优解唯一（不计两组对调）。

**源码核对。** 点击“恢复推荐”。一侧主要是统一入口、压缩和本地文件处理，另一侧主要是远程存储适配器和辅助代码。两条跨组依赖分别来自 [__init__.py 第 59 行](https://github.com/piskvorky/smart_open/blob/b1ca627070886feb2070e8c4c565b57ff8187f84/smart_open/__init__.py#L59) 对 `s3.py` 的导入，以及 [smart_open_lib.py 第 26、35、36 行](https://github.com/piskvorky/smart_open/blob/b1ca627070886feb2070e8c4c565b57ff8187f84/smart_open/smart_open_lib.py#L26-L36) 对 `utils.py` 的导入。后一项重复导入只计一个方向的权重。[transport.py 的动态注册](https://github.com/piskvorky/smart_open/blob/b1ca627070886feb2070e8c4c565b57ff8187f84/smart_open/transport.py#L96-L104) 说明静态分析有边界，实际拆包还要检查运行时加载的模块。

**换机时**，请保持 `CutScope` 与 `演示仓库` 两个文件夹同级，并保留 `演示仓库/pyyaml`、`演示仓库/pyjson5` 和 `演示仓库/smart_open` 的名称。仓库放在其他位置时可用“本地文件夹”手动导入。以上数字对应各自的 Git 提交。修改本地源码或更新仓库后，重新分析的结果可能改变。

## 2. 课题出发点与数学问题

本项目源于《统计模型：理论与实践》课程。选题取自 OpenAI 数学手稿集的 **第 117 结果族**，具体手稿为 [Near-square-root logarithmic integrality gaps for uniform sparsest cut](https://github.com/openai/math/tree/main/preprints/Near-square-root-logarithmic-integrality-gaps-for-uniform-sparsest-cut-September-24-2026)。项目聚焦软件工程中的模块拆分与依赖审查。

维护者拆分一个代码包时，需要知道哪些文件适合放在一起，哪些导入会跨过边界。只数跨组边，容易把一个外围文件单独划出。均匀最稀疏割还考虑这次划分一共分开多少对文件，由此比较不同规模的分组。

对有 n 个顶点的无向加权图，选非空真子集 S，最小化

```text
φ(S) = 跨组边权总和 / (|S| × (n − |S|))
OPT  = 所有合法二分中最小的 φ(S)
```

“均匀”指每对不同顶点的需求都为 1，包括没有直接相连的点对。边的容量可以不同。真实二分为节点分配 0 或 1 标签。Goemans–Linial 半正定松弛（GL SDP）允许节点取向量，并要求平方欧氏距离满足三角不等式。原来的二分仍然可行，故 GL 最优值不超过 OPT。当 GL > 0 时，整数性间隙为 **OPT / GL**。

手稿给出一系列规模趋于无穷的构造实例，满足 `OPT / GL ≥ c·√(log n)/(log log n)³`，其中 c 为正常数。这个下界接近 ARV 的 `O(√log n)` 上界。结论针对特定实例序列，每个实际仓库需要单独验证。五节点图说明有限实例如何产生间隙，无法据此推出渐近定理。[形式化结果范围](https://github.com/openai/math/blob/main/lean/docs/117.md) · [ARV 上界](https://people.eecs.berkeley.edu/~vazirani/pubs/arvfull.pdf)

## 3. 分析方法与设计取舍

| 开发前的问题 | 设计决定 | 验收证据 |
|---|---|---|
| 依赖能否追溯？ | 把仓库锁定到提交 SHA，静态解析 Python 导入，保存方向和行号。 | 点击跨组依赖可定位到同一版本的源码。 |
| 分数能否核对？ | 小图固定一个顶点的组别，枚举其余分配并排除空组。 | n 个顶点有 2^(n−1)−1 个互补去重的割，8 个文件对应 127 个割。 |
| 计算量能否控制？ | 小图精确穷举，大连通图改用多起点广度优先遍历（BFS）。 | 页面显示求解方法，区分精确最优值和启发式上界。 |
| 数学结果如何与工程联系？ | 为真实划分提供可核查的路径下界，再用五节点图演示严格的整数性间隙。 | pyjson5 的路径下界小于真实最优值，五节点图的松弛最优值可由解析证明确定。 |

### 从源码到推荐

- **取数与范围**　可读公开 GitHub 仓库、指定 40 位提交 SHA，或通过浏览器选择本地文件夹。代码只作为文本解析。项目内目录用于筛选计分范围，GitHub 下载及解包限制作用于整个仓库。
- **建图**　每个范围内的 Python 文件是一个节点。用 AST 解析 `import` 和 `from … import …`，支持常见的包、相对导入和 `src/` 布局。重复导入同一目标只给该方向计 1，所有行号保留。两个文件相互导入时，无向边权为 2。动态加载、隐式包初始化、运行时调用强度和业务职责需要额外证据。
- **求解**　少于 2 个文件时二分无定义。多个连通分量可整体分组，获得零割，也可只分析最大连通分量。2–18 个节点的连通图精确枚举。超过 18 个节点的连通图从至多 7 个起点扫描 BFS 前缀，取其中最低分。对 2–18 个节点还可精确求解两组文件数相差至多 1 的均衡对照。
- **交互**　节点可拖动、缩放并查看上下游。拖动仅改变位置，点击分组栏的移动按钮才会更改组别。可筛选跨组依赖、切换方案、恢复推荐，并导出 JSON、分组 CSV、依赖 CSV 或打印当前视图。超过 28 个节点时图形聚焦局部，统计和明细仍覆盖整个选定范围。
- **数据限制**　单个 Python 文件至多 2 MiB，源码合计至多 8 MiB，最多 2,000 个 Python 文件。GitHub 压缩包上限 16 MiB，解压上限 64 MiB，条目上限 20,000。最近 8 份报告保存在当前浏览器同源存储中，受容量限制，历史不保存源码片段。换机或换端口后可重新分析或查看事先导出的报告。

### 最优性验证如何工作

对于 2–200 个节点的连通图，程序给每一对不同顶点选一条无向最短路。记边 e 的路径负载为 Lₑ，边权为 cₑ，最大拥塞为 ρ = maxₑ(Lₑ/cₑ)。对 GL 的每个可行距离，沿所选路径使用三角不等式，再将所有点对相加，得到

```text
所有无序点对的距离和 ≤ Σ Lₑ dₑ ≤ ρ Σ cₑ dₑ
1/ρ ≤ GL ≤ OPT ≤ 任一真实可行划分的得分
```

如果实际划分得分刚好等于 1/ρ，四个量相等，该图的整数性间隙就是 1。若两端未重合，当前证据只能给出范围，不能把“候选得分 ÷ 下界”直接当成整数性间隙。零割使 GL 与 OPT 都为 0，间隙无定义。程序实现了路径下界证明，通用 GL 数值求解器仍属于可选扩展。

## 4. 两段可以复现的 Web 演示

### A. 真实软件仓库，约 1 分 45 秒

**启动与复现。** 默认打开 `dpranke/pyjson5`。工作台优先解析本地源码。若缺少该目录，`app/example.json` 提供固定版本的 8 份完整 Python 源文件，工作台重新解析导入、调用和定义，并计算推荐分组、均衡对照和路径下界。切换到其他项目后，可在“新建分析”中点“载入默认项目”，也可从“分析历史”查看之前保存的分组报告。

如果要从 GitHub 联网复现，在“新建分析”中选择“GitHub 仓库”，先填地址，再填提交号和项目内目录。

| 字段 | 精确值 |
|---|---|
| 公开 GitHub 仓库 | `https://github.com/dpranke/pyjson5` |
| 指定提交 | `1b6c1e129e8281b2a703c77b31f89a0cf470f39e` |
| 项目内目录 | `json5` |
| 只分析最大连通分量 | 不勾选。本例本身连通。 |

1. 核对 8 个文件和 8 条有向依赖。勾选“仅跨组”，查看 `tool.py` 第 32、34 行分别导入 `lib.py` 和 `version.py`。
2. 在“方案对比”中比较单独分出 `__main__.py` 的 1/7 和推荐方案的 2/16。后者经过 127 种划分的穷举验证。均衡对照也选择 4 比 4，说明即使不限制两组大小，推荐方案已经达到均衡。
3. 在“最优性验证”中查看 28 对文件的路径。最大拥塞出现在 `tool.py` 和 `lib.py` 之间，值为 12。因此 **1/12 ≤ GL ≤ OPT = 1/8**。由此只能得出整数性间隙在 1 到 1.5 之间，不能确定实际间隙。

### B. 五节点数学实验，约 1 分 55 秒

使用顶部“数学原理”打开讲义，也可直接打开 [math-guide.html](math-guide.html)。第 1 节的[十节点实验](math-guide.html#cut)用于解释分母。点“最小割”单独分出 A，得分为 1/9。再点“均匀最稀疏割”，切断两条边、分开 25 对点，得分降到 2/25。展开点对清单和枚举表，可以核对分母和全部 511 种划分。

1. 进入第 3 节[算清两个最优值](math-guide.html#gap)。点“恢复初始划分”得到 6/6 = 1。点“看一组最优划分”后，一个 V 点单独成组，得分 2/4 = 1/2。点“试试二三分组”得到 3/6 = 1/2。展开枚举表，查看 15 个互补去重的割。
2. 向下滚动到“移动向量，观察松弛分数”。把 t 从右端 1/2 拖到最左端 1/3。六条边的平方距离和始终为 6，全部点对的平方距离和升到 40/3，分数降到 9/20 = 0.45。
3. 滑块给出可行向量摆法。展开下方证明或翻 PPT 第 12 页，通过对称化、三角约束和重心恒等式核对下界，确认 9/20 是全局松弛最优值。于是 **OPT / GL = (1/2)/(9/20) = 10/9**。

两段演示的结论可以这样概括。pyjson5 的真实最优分组已经确定，松弛最优值还只能给出范围。五节点实验则能精确算出两个最优值，得到 10/9 的间隙。

## 5. 工程文件与入口

| 包内路径 | 负责内容 |
|---|---|
| [START-WINDOWS.bat](START-WINDOWS.bat) | Windows 双击入口，检查解释器并打开本机服务。 |
| [app/app.py](app/app.py) | HTTP 服务与报告组装。`GET /` 打开工作台，`GET /example` 返回默认 pyjson5 报告，`GET /demos` 列出本地演示配置，`POST /analyze` 分析预设项目、本地导入或公开仓库，`GET /guide` 打开讲义。 |
| [app/github_source.py](app/github_source.py) | GitHub URL、提交与下载限制，内存读取源码。 |
| [app/dependencies.py](app/dependencies.py) | 建立模块索引，解析导入方向与行号，产生解析提示。 |
| [app/references.py](app/references.py) | 用 Python 语法树追踪导入别名、调用、引用和定义位置。 |
| [app/partition.py](app/partition.py) | 连通分量、精确与启发式划分、均衡对照、路径下界。 |
| [app/index.html](app/index.html)、[app/style.css](app/style.css)、[app/workspace.css](app/workspace.css) | 页面布局、响应式样式与深浅主题。 |
| [app/app.js](app/app.js)、[app/graph.js](app/graph.js) | 交互状态、证据、历史和导出，以及依赖绘图与局部视图。 |
| [app/reader.js](app/reader.js)、[app/matrix.js](app/matrix.js) | 源码侧栏、文件和符号搜索、依赖矩阵。 |
| [tools/editor/](tools/editor/)、[app/vendor/editor.js](app/vendor/editor.js) | 源码查看器的构建脚本、锁定的依赖版本和离线运行文件。 |
| [app/example.json](app/example.json)、[app/icons.svg](app/icons.svg) | pyjson5 的备用快照与本地图标。 |
| [math-guide.html](math-guide.html) | 十节点分组对比与五节点松弛实验。服务端用相对路径从 `app/` 上一级读取。 |
| [defense/CutScope.pptx](defense/CutScope.pptx)、[defense/Speaker-Notes.docx](defense/Speaker-Notes.docx) | 10 页主讲加 2 页备查、约 10 分钟逐页讲稿和 5 个追问。 |

[修订版讲稿](defense/CutScope-答辩讲稿-修订稿.docx) 和原始答辩材料保留了早期的演示案例。当前工作台默认使用 pyjson5，操作说明与数值以[项目展示第 9 节](把一张图分为两组%20项目展示.html#repository-example)和本文为准。

### 测试与构建

在仓库根目录运行离线测试，覆盖默认分组、别名、重复导入、同名参数、文件范围和定义定位等场景。

```sh
python -B -m unittest discover -s tests -v
```

可选的 [浏览器测试](tests/workspace.cjs) 使用 Node.js、Playwright 和已安装的 Chrome。测试会启动临时本机服务，检查源码跳转、外部导入、矩阵、分组撤销和窄屏显示。请使用原版 pyjson5 示例。如果解释器命令不是 `python`，可将环境变量 `PYTHON` 设为解释器路径。

```sh
npm install --prefix tests --no-save --package-lock=false playwright
node tests/workspace.cjs
```

仓库已包含构建好的查看器。修改 `tools/editor/` 后，可用 Node.js 和 npm 重新生成 `app/vendor/editor.js` 与第三方许可清单。

```sh
npm ci --prefix tools/editor --ignore-scripts
npm --prefix tools/editor run build
```

## 6. 第三方材料

- [默认快照](app/example.json) 包含 [pyjson5 v0.9.28](https://github.com/dpranke/pyjson5/tree/1b6c1e129e8281b2a703c77b31f89a0cf470f39e) 的 `json5/` 目录下的 8 个 Python 文件，保留各文件原有的版权声明。参见 [pyjson5 上游许可文件](third_party/pyjson5-LICENSE.txt)。
- 只读源码查看器基于 [CodeMirror](https://codemirror.net/)，运行时依赖和许可收录在 [editor-LICENSES.txt](third_party/editor-LICENSES.txt)。
- [图标文件](app/icons.svg) 内含 Lucide 和 Feather 图标的版权及许可声明。
- 三个演示仓库的源码由各自的上游仓库提供，使用时请参阅相应的许可文件。
