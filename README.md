# vgm_dump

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

`src/` 存放分析和转换代码，`scripts/` 存放依赖准备脚本，`test/` 存放测试，`docs/` 存放技术笔记。仓库不附带游戏 ROM、模拟器安装包、第三方音频模块、配乐或采样。生成文件均保留在本地。
