# 长沙麻将

支持单机、亲友联机与观战的长沙麻将项目，包含网页客户端、Android 应用和联机服务端。仅供娱乐，禁止赌博。

## 本机运行

在仓库根目录运行以下命令。已使用 Node.js 22.11.0 验证。网页构建所需的二维码库和服务端 WebSocket 库已随源码保存。

```sh
node tools/bundle.mjs
node --experimental-sqlite server/mj_server.mjs --host 127.0.0.1 --port 8796 --udp 0
```

在本机打开 [游戏首页](http://127.0.0.1:8796/)。本地服务使用独立的数据目录 `server/logs/`。修改客户端源码后重新运行构建命令。

## 验证

```sh
node tools/verify.mjs
```

该脚本构建客户端并运行规则、AI、界面模拟及本地联机测试。追加 `--long` 可以扩大模拟对局样本。

## 项目目录

| 目录 | 内容 |
| --- | --- |
| client | 牌桌、规则、AI、界面、素材和测试 |
| server | 联机服务、房间、战绩、回放、语音及更新策略 |
| android | Android WebView 容器、原生通话和更新组件 |
| tools | 打包、回归验证及开发工具 |
| engine | 早期 Python 版本及测试 |
| docs | 维护文档、协议和版本记录 |

## Android 构建

现有打包脚本面向 Windows。准备 Python、JDK 17 和 Android SDK 34，检查 `tools/build_apk.py` 中的 JDK、SDK 和项目路径设置。使用 `python tools/build_apk.py` 构建。

签名密码从环境变量 `MJ_STORE_PASSWORD` 或本机文件 `tools/.signing-password` 读取。更新已安装应用必须使用原签名文件 `tools/lixian.keystore`。新建签名仅用于独立安装，无法覆盖原应用。

## 存档范围

首个提交记录开发工作区的源码与运行素材，包含未发布改动。正式发布以实际验证过的构建为准。签名文件、服务器凭据、玩家数据库、反馈、日志、开发机工具链、安装包和本地备份均不入库。
