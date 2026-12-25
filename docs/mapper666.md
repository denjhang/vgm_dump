# 《月下夜想曲》NES 移植版 · Mapper 666 音频调查

## 导出结果

- 扩展版 `NSF/Expansion` 和 标准版 `NSF/2A03` 各 49 个单曲 NSF，均由 Enhanced ROM 内的配乐数据转换。按游戏 Sound Test 排序，01–40 为主曲目，41–49 为附加条目。两种配乐分别附有 M3U 播放列表。
- 曲目索引 `NSF/tracks.csv` 列出源页、循环起止帧、6502 回放峰值周期和文件大小。NTSC 每次 PLAY 为一帧，帧号从 0 开始，结束帧不计入循环。循环由驱动状态确定，可能包含曲终静音。PC 播放器的自动淡出或静音检测仍会影响播放时长。
- 在 v0.836 上，用 FFmpeg/libgme 另行解码前 20 秒，全部 98 首均有非静音输出。逐帧执行生成的 NSF 到首次回跳，对照适配后的寄存器事件，全部通过。另跑一轮原驱动，逐帧比较两轮写入也全部通过。未逐曲人工听审。
- 扩展版使用 $3D 标志，包含 VRC6、FDS、MMC5、N163 和 5B。未观察到 VRC7 音乐端口写入。RC666 额外的采样、两路合成、回声与专用混音无法由这些标准端口完整表示。49 首扩展曲中，21 首触发 $41CC，38 首触发 $41EC。这些额外触发不进入通用 NSF。原生 APU DMC 采样随文件保留。N163 ExtWave 出现在 01 和 14，低 64 字节波表映射到常规 RAM。音量、音色和帧内写入时刻可能与卡带不同。

## 从用户提供的 Enhanced ROM 重建

按[快速开始](../README.md)准备依赖与本地文件。执行以下命令会重新生成分析记录并覆盖对应的 NSF。

```powershell
npm run export
```

1. ROM 内未扫描到 NESM 加 $1A 或 NSFE。Sound Test 页号表位于文件偏移 $889B，曲名从 $88CC 开始，每项 23 字节。扩展曲页的 +$70 指向配套 2A03 曲页。MSTREAM1 的 203 个标记中包含共享数据页，不能直接视作 203 首曲子。
2. trace.mjs 在 $8008 进行初始化，每帧调用 $800B，模拟 $4118 换页。令 $4180 返回零以选用驱动自带的八路 CPU 路径，隔离游戏音效。通过 $0200–$023F 状态找循环。compare.mjs 用官网 M666Sequencer 对照扩展曲前三路输出，累计核对 2,045,594 次寄存器写入，并复核两版循环。
3. build.mjs 把常规音频端口转换为 NSF 地址，保留帧内顺序，在 $8000 放置回放代码，$D000 放置事件窗口，$E000–$FFFF 用于 DMC。它按 $411E、$410E 的页号和 $4012、$4013 的采样范围复制实际触发的 DMC 数据。输出为寄存器事件回放型 NSF，不包含完整游戏。峰值周期不含 DMC 总线占用。

## 版本

| 版本 | 整文件 CRC32 | 区别 |
|---|---|---|
| Enhanced v0.836 | 40351EB5 | 12 kHz 对白，首选 |
| Standard v0.836 | 47425E0E | 对白提示音，仍有两套配乐 |
| EverDrive N8 Pro compact | 33D5E5B9（官网文件标识） | 精简音频，缺 VRC7、额外两路波表与回声 |

[更新器](https://sotn.thefirstboss.com/2026-12-24_16-20-40/updater.html) 对前两版按整个文件校验。[项目主页](https://sotn.thefirstboss.com/) 和 [网页版](https://sotn.thefirstboss.com/2026-12-24_16-20-40/) 列出 40 首扩展编曲。版本选择与配乐选择相互独立，标题画面按 Select 切换 Expansion 与 Standard 2A03。有存档后，在 File Select 按右进入 Sound Test，可供逐曲比对。

## 本地文件诊断

在仓库根目录执行，文件名换成本地实际文件。压缩包需先解压。

```powershell
npm run probe -- local/roms/SotN-Enhanced-40351EB5.nes
npm run probe -- "NSF/Expansion/01 - PRAYER.nsf"
npm test
```

- 只读输入，输出 JSON。识别 NES 2.0、PRG 边界、trainer 与 Voice12 的 RC12IMA1 标记。扫描 NESM 加 0x1A 和 NSFE，报告候选偏移。普通 NSF 头通常无法单独确定文件结尾，命中也需验证。每个搜索模式最多显示 512 处。
- codeCandidates 给出 6502 对 $4180、$4181 的常见访问模式在文件中的偏移。数据也可能碰巧匹配，应结合反汇编或断点确认。
- mstreamMarkers 搜索 MSTREAM1 文本。自动测试只选落在定序器 16 KiB 页首的标记。可在文件名后附加测试步数和 $4118 低字节，例如 `300 0x22` 对应第 04 曲的扩展页。
- sequencerProbes 以网页定序器检查三路指针和命令，仅汇总写入次数。时间步长用于排空事件队列。no fault 只表示这段步数内没有解码错误。缺少 CPU 端写入、初始化和采样，不能据此判断音色、曲长或曲目数。

## 定序器与 CPU 的分工

[mapper666.js](https://sotn.thefirstboss.com/2026-12-24_16-20-40/js/mapper666.js?v=m666-seq836) 的 writeReg 和 [m666_sequencer.js](https://sotn.thefirstboss.com/2026-12-24_16-20-40/js/m666_sequencer.js) 的 tick、target、command 给出了以下行为。

1. 写 $4181 重置。写 $4180 值 $5E 且 PRG 至少有 496 个 16 KiB 页时，调用 tick。读 $4181 会推进事件并返回状态，$80 忙、$40 出错、$00 空闲。
2. 首次 tick 取 $4118 对应的 prgLo[0] 为 B。取数基址是 PRG 起点加 (256 + B) × $4000。PRG 起点通常为文件偏移 $10，有 trainer 时再加 $200。避免将 CPU 换页窗口与定序器独立的读地址混用。
3. 第 7、6、5 路的起始字段偏移分别是 $15、$14、$13。对每个字段，低字节、高字节、页号分别在 +0、+8、+16。高字节只取低六位，页号相对 PRG 第 256 页。顺序读在本页内回绕。
4. 三路流包含延时、短调用、跨页跳转和压缩寄存器写入。6502 仍驱动 PLAY、APU/DMC、第 4 路与采样换页。CPU 对 VRC6 或 FDS 音量的写入还可能触发定序器回写缓存。只观察 CPU 总线也会漏掉硬件内部事件。

| Mapper 666 地址 | 用途 | 普通 NSF 适配关注点 |
|---|---|---|
| $4040–$408A、$41AB | FDS、混音 | 区分标准寄存器与附加控制 |
| $41A0–$41AA | VRC6 | 三组振荡器、控制与音量 |
| $41AC–$41AE | VRC7 | 需检查 CPU 侧写入与端口时序 |
| $41B0–$41B2、$41B6 | N163 | 地址自增和波表 RAM |
| $41B3–$41B5 | Sunsoft 5B | 多芯片播放器的端口冲突 |
| $41B8–$41C2 | MMC5 双脉冲、PCM、混音 | 自定义混音控制不能直接照搬 |
| $41C3–$41CC、$41E8–$41EC | 本地音效、音乐和鼓采样 | 三套独立 RAM 与播放控制 |
| $41CD–$41E7、$41FE | Audio V3 控制、波表合成、回声、语音 | 语音触发与配乐分开统计 |

采样与效果依据 [mmc5_audio.js](https://sotn.thefirstboss.com/2026-12-24_16-20-40/js/mmc5_audio.js?v=m666-voice12b) 和 [n163_audio.js](https://sotn.thefirstboss.com/2026-12-24_16-20-40/js/n163_audio.js?v=m666-v2)。参考源码保留在 reference 目录。

## NSF 可行性

[NSF 规范](https://www.nesdev.org/wiki/NSF) 的 $7B 可以声明六种常见扩展芯片，全部启用时为 $3F。这个值无法替代驱动程序，也不会实现 RC666 定序器、额外本地 DMC、波表合成与回声。[NSF2](https://www.nesdev.org/wiki/NSF2) 和 [NSFe](https://www.nesdev.org/wiki/NSFe) 也没有定义这套硬件。保留完整音色时应以支持 RC666 的播放环境为参照。普通 NSF 需要适配 INIT、PLAY、换页和寄存器，并逐曲标明无法保留的效果。仅修改文件头不能完成转换。
