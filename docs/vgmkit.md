# VGMKit 0.3.0

## 下载与播放

从 [v0.3.0](https://github.com/denjhang/vgm_dump/releases/tag/v0.3.0) 选取所需 ZIP。解压后用支持 VGM 的播放器打开包内 M3U。TXT 记录版本、署名、曲序和已知限制。各版本的 SHA256SUMS.txt 提供附件校验值。

### v0.3.0 新增 15 包，共 224 个条目

| 平台 | 作品 | 包数 | 条目 |
|---|---|---:|---:|
| Game Gear | Fatal Fury Special、GG Aleste 3、Paperboy、Puzzle Bobble、Shikinjo、Tempo Jr. | 6 | 73 |
| DOS | Heroes of Jin Yong、Whale's Voyage | 2 | 43 |
| MSX2 | Nuts、Pleasure Hearts | 2 | 16 |
| 多平台及改编 | If，FM Towns、PC-9801、DOS、X68000 MDX、OPLL | 5 | 92 |

《饿狼传说 Special》按关卡表核对九名角色，坂崎良主题保留完整循环。《GG Aleste 3》采用 GG2SMS v1 的驱动，五个音乐数据区与对应 GG 镜像相同。两套编曲的曲目说明分别参考 [SMS Power](https://www.smspower.org/Music/FatalFurySpecial-GG) 和 [Aleste Collection 曲目表](https://w.atwiki.jp/gamemusicbest100/pages/9036.html)。

《金庸群侠传》片头用 YM2612 DAC 承载 PCM。Whale's Voyage 收录 OPL2 乐曲，独立 CD 音轨未包含在 VGM 包中。《If》收录全结局提示曲、FM Towns 扩展编曲和 PC-98 试玩版内嵌曲，MDX 和 OPLL 为改编集。Shikinjo 的 GG 版音乐作者和三首谜题曲的具体关卡尚未确认。Puzzle Bobble 两首约 19 秒的曲目依据循环周期和数据大小区分。

### [v0.2.0](https://github.com/denjhang/vgm_dump/releases/tag/v0.2.0) 的 18 包，共 393 个条目

| 平台 | 作品 | 包数 | 条目 |
|---|---|---:|---:|
| MSX | Kyokugen，FM / PSG，音乐与音效分开 | 4 | 100 |
| MSX | Be-Bop Bout，FM / PSG | 2 | 34 |
| MSX | Knuckle Duster | 1 | 5 |
| MSX | Lagrange Point Music Player | 1 | 31 |
| MSX | Lilly's Saga | 1 | 20 |
| MSX | Product of Hearts，音效 | 1 | 19 |
| Mega Drive | Cho Ren Sha 68K MD，Original / Arranged | 2 | 24 |
| Mega Drive | Chrono Trigger Genesis，序章 | 1 | 27 |
| Mega Drive | Final Fight MD | 1 | 22 |
| Mega Drive | Attack of the PETSCII Robots | 1 | 11 |
| DOS | Attack of the PETSCII Robots，OPL2 / PC Speaker | 2 | 14 |
| DOS | The Legend of Sword and Fairy，OPL2 | 1 | 86 |

《仙剑》保留英文曲名和繁体中文 GD3。路线和可选事件会影响实际出现顺序。Kyokugen 的 Six-Voice Interlude 和 Three-Note Chime 仍使用描述名。PC Speaker 版通过 AY-3-8910 表示扬声器音调。音效也计入条目总数。

## 独立提取

从工具 ZIP 或仓库根目录运行。需要 Python 3.10+。支持下列指定版本，镜像内容的校验值见 [入口脚本](../scripts/vgmkit/__main__.py)。工具只读本地输入，不下载镜像。输出目录必须是新路径。成功后会得到带 GD3 的 VGZ 和按发布顺序排列的 M3U。每首解压后的 VGM 必须与发行索引中的 SHA-256 一致。

| 参数 | 输入 | 数量 |
|---|---|---:|
| lag | Tiny Yarou 的 2021 MSX 播放器，720 KiB DSK | 31 |
| lilly | Lilly's Saga 1.2，ROM 或只含一份 ROM 的 ZIP | 20 |
| cho-original | Cho Ren Sha 68K MD R37，BIN | 12 |
| cho-arranged | 同一 R37 镜像，改编模式 | 12 |
| ct | ChronoTriggerGenesis 序章 testrom.bin 或含该文件的项目 ZIP | 27 |
| ff | Final Fight MD 0.98b+，BIN | 22 |
| ffs | Fatal Fury Special 美版 Game Gear，GG 或单一 GG 文件的 ZIP | 17 |
| gga3 | GG Aleste 3 GG2SMS v1，SMS 或单一 SMS 文件的 ZIP | 17 |

```sh
python scripts/vgmkit extract lag LAGRANGEPOINT_MusicPlayer.dsk out-lag
python scripts/vgmkit extract lilly Lilly.zip out-lilly
python scripts/vgmkit extract cho-original ChoRenSha_MD_R37.bin out-original
python scripts/vgmkit extract cho-arranged ChoRenSha_MD_R37.bin out-arranged
python scripts/vgmkit extract ct ChronoTriggerGenesis-main.zip out-ct
python scripts/vgmkit extract ff "Final Fight MD v098b+ Patreon test MauroXavier.bin" out-ff
python scripts/vgmkit extract ffs "Fatal Fury Special (USA).gg" out-ffs
python scripts/vgmkit extract gga3 "GG Aleste 3 GG2SMS v1.sms" out-gga3
```

MSX 两个入口直接读取 YM2413 寄存器流。《超连射》解析十个声部和定时器，比较连续两次循环。ct 和 ff 需要小端主机及支持 C99 的 GCC，支持用 CC 环境变量指定编译器路径。它们在临时目录编译 Z80 记录器，运行镜像中的驱动并捕获 FM、PSG 和 DAC 写入。转换可能需要数分钟。请勿使用 Python 的 -O 参数。

ffs 和 gga3 也需要 C99 编译器，默认使用 gcc，可设置 CC 指向编译器路径。程序在临时目录使用随附的 Z80 核运行本地驱动，记录每帧 PSG 和立体声端口写入，并按复核过的帧数和循环位置导出。gga3 的输入是 GG2SMS v1 移植版，原版 GG 文件不能直接用于此命令。工具包不含游戏镜像。

## 查看、校验和重打包

```sh
python scripts/vgmkit inspect "out-lag/01 Theme of Isis.vgz"
python scripts/vgmkit verify Lagrange_Point_Music_Player_MSX2.zip
python scripts/vgmkit pack unpacked-release-folder rebuilt.zip
```

inspect 接受含 GD3 的 VGM 或 VGZ。verify 检查发行 ZIP 的文件清单、播放顺序、GD3 和每首解压后的完整 VGM 摘要。v0.3.0 新增包还校验 M3U、TXT 和随包 PNG 的摘要。pack 的输入目录应包含完整发行包的文件，保留扁平目录结构。提取命令只生成音乐和歌单。验证整份 ZIP 请对照 SHA256SUMS.txt。

## 署名参考

- [Tiny Yarou 的 MSX 演示及移植说明](https://www.youtube.com/watch?v=BIPVsOjonjY)、[畑亜貴的作曲和编曲目录](https://akihata.jp/works/music/9817/)、[FC 原声复刻版](https://ac-mall.jp/emca-0021)
- [Masaki Arita 的 Knuckle Duster 制作回顾](https://note.com/m3k/n/nd32d484dc576)
- [超连射 MD](https://henrain.itch.io/cho-ren-sha-md)、[Final Fight MD](https://mxretrodev.itch.io/final-fight-md)、[ChronoTriggerGenesis](https://github.com/martinsomorg-cpu/ChronoTriggerGenesis)
