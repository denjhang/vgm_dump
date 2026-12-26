# vgm_dump

从本地游戏文件提取 VGM 和 NSF，检查芯片指令、曲目署名及循环。成品和便携源码工具可在 [GitHub Releases](https://github.com/denjhang/vgm_dump/releases) 分别下载。

## VGM 曲包与工具

[v0.3.0](https://github.com/denjhang/vgm_dump/releases/tag/v0.3.0) 新增 15 个曲包，共 224 个音乐与音效条目，涵盖 Game Gear、DOS、MSX2 和《If》的五种版本及改编。早期的 18 个曲包仍可从 [v0.2.0](https://github.com/denjhang/vgm_dump/releases/tag/v0.2.0) 下载。解压后用支持 VGM 的播放器打开 M3U。每包附英文说明，部分附截图。

使用 Python 3.10 或更高版本。以下命令从仓库根目录运行。

```sh
python scripts/vgmkit --help
python scripts/vgmkit verify Lagrange_Point_Music_Player_MSX2.zip
python scripts/vgmkit extract lag LAGRANGEPOINT_MusicPlayer.dsk out-lag
```

核对及重打包支持 33 套、617 个条目。独立提取支持 7 款游戏的 8 套输出，含 GG《饿狼传说 Special》和使用 GG2SMS v1 驱动的《GG Aleste 3》。详见 [工具说明与版本范围](docs/vgmkit.md)。

## Mapper 666 与 NSF

用本地 NES ROM 分析 Mapper 666 音频驱动，导出可独立播放的 NSF，并对照原驱动检查声部与循环。

目前的曲目导出适配《月下夜想曲》NES 移植版 **Enhanced v0.836**，整文件 CRC32 为 `40351EB5`。同一份 ROM 包含 Expansion 和 2A03 两套配乐，各 49 个 Sound Test 条目。通用文件检查器还可以读取其他 NES、NSF 和 NSFe 文件。

## 快速开始

使用 Node.js 24.2 或更高版本、npm 和 curl。以下命令在仓库根目录运行。Windows PowerShell 若限制运行 npm 脚本，可用 `npm.cmd`。

```sh
npm ci --ignore-scripts
npm run setup
npm test
```

`setup` 从[项目的网页模拟器](https://sotn.thefirstboss.com/2026-12-24_16-20-40/) 获取六个 JavaScript 模块，逐个验证 SHA-256 后放入 `reference/`。缓存匹配时可以离线运行。单元测试使用合成的静音数据，无需游戏文件。

将自备的 ROM 放到 `local/roms/SotN-Enhanced-40351EB5.nes`。也可以设置环境变量 `SOTN_ROM` 指向现有文件。检查器直接接收路径参数。

```sh
npm run probe -- local/roms/SotN-Enhanced-40351EB5.nes
npm run export
```

导出按顺序执行 `trace`、`compare`、`build`。程序在模拟 CPU 上运行音乐驱动，查找重复状态，复核两轮寄存器写入，最后逐帧执行生成的 NSF 并验证首次回跳。再次运行会覆盖同名输出。

| 命令 | 用途 | 本地输出 |
|---|---|---|
| `npm run probe -- <文件>` | 读取文件头，扫描曲流和入口线索 | 终端 JSON |
| `npm run trace` | 跟踪两个版本的播放状态、换页与采样 | `local/reports/tracks.json` |
| `npm run compare` | 对照硬件定序器并检查原驱动循环 | 终端统计 |
| `npm run build` | 按曲目导出并验证 NSF | `NSF/Expansion/`、`NSF/2A03/`、播放列表和曲目表 |
| `npm run samples` | 导出辅助低音、鼓采样及波表 | `Samples/` |
| `npm run partita` | 渲染第 12 曲、分离声部并生成多芯片测试文件 | `Partita/` |

后两条命令可在 `npm run export` 成功后执行。

## 听感差异

扩展版使用 NSF 芯片标志 `$3D`，保留 2A03、VRC6、FDS、MMC5、N163 和 Sunsoft 5B 的常规端口。RC666 的两路专用波表合成、回声、辅助采样和混音控制没有等价的标准 NSF 端口。第 12 曲的分轨可用来区分导出损失与播放器兼容性问题。

- [Mapper 666 寄存器、驱动与验证方法](docs/mapper666.md)
- [辅助 DMC 采样与波表](docs/samples.md)
- [Wood Carving Partita 分轨和六组音源测试](docs/partita.md)

## 仓库内容

`src/` 存放 NSF 工具，`scripts/vgmkit/` 存放 VGM 工具和发行曲目索引，`test/` 存放测试，`docs/` 存放技术笔记。仓库和发行附件不含游戏 ROM。Z80 核心来自 [superzazu/z80](https://github.com/superzazu/z80)，附带[原始许可](scripts/vgmkit/z80/LICENSE)。
