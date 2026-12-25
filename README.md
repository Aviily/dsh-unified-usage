# DS 与火山统一用量挂件

把 DeepSeek 余额记账和 火山方舟套餐额度 放进同一个 DSH 悬浮挂件，避免两个鲸鱼挂件重叠（需要提前安装配套的插件）。

## 功能

- `1 DS`：DeepSeek 总余额、充值余额、赠金、今日已用，以及本地账本的近 7 天、本月和保留期内累计。
- `2 火山`：通过本机 Ark CLI 查询 Agent Plan / Coding Plan 的 5 小时、周、月额度、已用百分比和重置时间。
- 一个悬浮入口；点击展开，支持拖动并记住位置，靠近视口边缘时会自动调整展开方向。
- 面板打开时，按 `1` 切到 DS，按 `2` 切到火山，按 `Escape` 收起；页签也支持方向键。
- 刷新失败时保留上次可用数据并提示，不会把旧数据清零。

## 环境要求

- DSH `0.4.0-alpha.1`（已在 Windows 桌面端测试；其他版本未验证）。
- 已安装并启用 [`dsh-whale-widget`](https://www.npmjs.com/package/dsh-whale-widget) `0.4.3`。它的小鲸鱼界面会被本插件隐藏，后台余额与记账服务继续工作。
- 已安装并登录 Ark CLI `1.0.106`。运行 `arkcli usage plan --format json` 应有套餐输出。
- 若安装了原 `dsh-ark-usage`，建议停用它的 bundle，避免重复的配置面板。

插件运行不需要 Node.js；Node.js 22 以上只用于运行测试。

## 安装

把仓库克隆或下载到固定目录，例如：

```powershell
git clone https://github.com/Aviily/dsh-unified-usage.git
```

在 DSH Desktop 当前 profile 中，通过内置插件管理器安装这个本地目录的绝对路径。CLI profile 可以使用：

```sh
dsh plugin --profile <profile> add link:/absolute/path/to/dsh-unified-usage
```

确认 `dsh-whale-widget` 已启用。安装完成后如未出现挂件，完全退出并重新打开 DSH。停用或删除本插件后，小鲸鱼原界面会在下次加载时恢复。

## 数据来源

- DS 页读取 `dsh-whale-widget` 的 `/dsh-whale/balance.json` 与后台服务，间接查询 DeepSeek 官方余额；本地账本来自 `~/.dsh/.dshw-usage.json` 及其归档。本插件不修改账本，累计金额只覆盖主账本保留期，属于本地记录或估算。
- 火山页直接执行 Ark CLI 的 `usage plan --format json`，不读取 AK/SK，不发送模型推理请求，不消耗套餐额度。
- 新路由 `/api/unified-usage` 是只读接口，只接受回环地址访问；不包含遥测或第三方脚本。
- 插件包不包含 API Key、Cookie 或机器专属凭据。

## 开发与测试

`client.js` 已是 DSH 直接加载的客户端模块，`index.js` 是 ESM Host 入口，不需要额外编译或打包步骤。

```powershell
node --check index.js
node --check client.js
node --test tests/unified.test.mjs
```

## 已知限制

- DS 页依赖 `dsh-whale-widget` 的 Host 接口；缺少它时 DS 页会提示数据不可用，火山页仍可独立工作。
- Agent Plan 与 Coding Plan 的窗口数量和名称取决于 Ark CLI 返回；当前重点验证的是 Agent Plan Medium。
- 插件隐藏旧挂件依赖 DSH 的页面注入事件，已在桌面端重启后验证；其他客户端形态未保证。

## 许可

MIT
