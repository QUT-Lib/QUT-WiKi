---
top: 4
---

# 站点功能说明

本页介绍 QUTWiKi 在 VitePress 基础上自行开发的功能，方便编写者查阅使用。

---

## 一、XLSX 表格卡片渲染

在 Markdown 中引用 Excel 文件，自动转为卡片网格展示。

### 基本语法

````markdown
```xlsx /resources/文件.xlsx name=卡片名称列&key=分组列1,分组列2&hide=隐藏列1,隐藏列2&contact=联系方式列&avatar=头像列&desc=描述列&tag=标签列
```
````

> 路径和参数之间用**空格**分隔。旧写法 `?` 分隔仍然兼容；腾讯文档 URL 自身带查询参数时应使用空格分隔插件参数。

### 参数说明

| 参数 | 说明 | 示例 |
|------|------|------|
| `name=A` | 卡片名称列 | `name=学生社团名称` |
| `key=B,C` | 分组列，支持多级分组（`h3` 标题）。<br>不填则不分组，所有卡片平铺。 | `key=业务指导单位` |
| `hide=D,E` | 隐藏的列（不渲染） | `hide=序号` |
| `contact=F,G` | 底部联系方式，每个值前带链接图标；点击可复制其中的数字。值形如 `QQ群：xxx` / `微信个人：xxx` 时自动显示对应的平台图标 | `contact=联系方式` |
| `avatar=H` | 头像列：URL 直接使用，QQ 群号自动拼接 `p.qlogo.cn` 地址 | `avatar=群头像链接` |
| `desc=I` | 描述列，显示在名称下方 | `desc=简介` |
| `tag=J,K` | 标签列（逗号分隔），指定后**只**渲染这些列为标签；<br>不指定时回退到旧行为：所有非隐藏/非联系列自动变为标签 | `tag=备注` |
| `table=Sheet名` | 指定工作表（默认读取第一个） | `table=兴趣群` |
| `#Sheet名` | 等价于 `table=Sheet名`（写文件路径后面） | `文件.xlsx#兴趣群` |

### 卡片布局

当指定 **`avatar`** 参数时（新版样式）：

```
模糊背景图 → 圆形头像 → 名称 → 描述 → 标签 → 底部联系方式（带链接图标）
```

未指定 `avatar` 时（旧版兼容）：

```
文字圆形头像 → 名称 → 标签 → 联系方式
```

- 卡片固定宽度 **240px**，按容器宽度自动折行，移动端自适应
- 卡片等高，长文字自动换行，无需担心溢出

- 只有数字部分会渲染为可点击样式，点击后复制该段数字，并在文字上方提示“复制成功”
- 多个联系方式可用换行或竖线 `|` 分隔，每一项都会单独渲染为可复制项

### 值分隔规则

- **tag** 列：按中英文逗号 `,` `，` 或换行 `↵` 分割为独立标签
- **contact** 列：按换行 `↵` 分割，多值用竖线 `|` 分隔
- **avatar** 列：URL 直接使用，纯数字自动拼接为 `https://p.qlogo.cn/gh/{数字}/{数字}/0/`

### 文件来源与限制

- 本地 XLSX 必须位于 `docs/resources/`，不能使用目录穿越、绝对路径或仓库外文件
- 远程来源仅允许规范的 `https://docs.qq.com/sheet/` 分享链接，不支持任意 HTTP(S) XLSX 直链
- 单个 XLSX 最大 20 MiB，最多 20 张工作表
- 单张工作表最多 5000 行、100 列；超限时构建会显示错误信息

### 腾讯文档

腾讯文档（`docs.qq.com`）等在线表格平台**不提供直接下载链接**，需通过后端同步服务中转：

```
markdown 在线链接 → 插件 → 后端 API → Chromium 同步 → 回传 xlsx → 本地缓存
```

**本地启动后端**：

```bash
cd code
npm ci --ignore-scripts
npm start
# 默认监听 http://localhost:3456
```

Linux 生产环境应使用 `code/Dockerfile` 构建镜像，由镜像构建阶段准备 Chromium 系统依赖；不要在服务启动时执行 `npm install` 或 `apt-get`。启动后，Markdown 中直接填写腾讯文档分享链接即可，构建时自动同步到本地 `docs/.http_cache/`，后续构建优先读缓存。

环境变量 `QUTWIKI_XLSX_API` 可指定后端地址，用于服务器部署场景。

同步 API 不支持 `force` 参数。服务端会执行请求限流、全局 Chromium 并发控制以及工作表和输出大小限制。

### 强制刷新远端表格

服务端缓存默认 1 小时，客户端 `docs/.http_cache` 同样 1 小时，任一层命中都会拿到旧数据。需要立即拉取最新表格时，用运维手段同时清掉两层缓存：

```bash
npm run build:refresh   # 清远端缓存 + 强制刷新构建（build:fresh）
npm run sync:refresh    # 只清远端缓存
```

`sync:refresh` 通过 SSH 登录同步服务器，删除缓存目录下的 `.xlsx`（脚本 `docs/scripts/refresh-sync-cache.mjs`），下次构建请求该文档时服务端缓存未命中，会用 Chromium 重新同步。环境变量可直接写在仓库根目录 `.env.local`（已 gitignore），也支持命令行传入。支持以下变量：

| 变量 | 默认 | 说明 |
|------|------|------|
| `SYNC_SSH_TARGET` | - | 完整 SSH 目标，如 `baimaoyun`（`~/.ssh/config` 别名）或 `root@1.2.3.4`；设置后忽略下面三项 |
| `SYNC_SSH_HOST` | 必填 | 同步服务器地址（不使用 `SYNC_SSH_TARGET` 时） |
| `SYNC_SSH_PORT` | - | SSH 端口，不填用 SSH 默认或 config 中的 `Port` |
| `SYNC_SSH_USER` | - | 登录用户，不填用 SSH 默认或 config 中的 `User` |
| `SYNC_SSH_KEY` | - | 私钥文件路径，不填则用默认密钥或 ssh-agent |
| `SYNC_CACHE_DIR` | `/tmp/qutwiki_xlsx_cache` | 服务端缓存目录；官方 Docker 镜像内为 `/cache` |
| `SYNC_DOCKER_CONTAINER` | - | 服务跑在 Docker 时填容器名，改用 `docker exec` 清理 |
| `SYNC_SSH_SUDO` | - | 设为 `1` 时用 sudo 删除 |
| `SYNC_SSH_STRICT` | - | 设为 `1` 时启用严格 host key 校验（默认 `accept-new`） |

GitHub Actions 部署流程（`.github/workflows/deploy.yml`）支持手动触发（Run workflow）时勾选 **force_refresh**：会先清远端缓存，再用 `build:fresh` 构建。需在仓库 Secrets 配置 `SYNC_SSH_HOST`、`SYNC_SSH_PORT`、`SYNC_SSH_USER`、`SYNC_SSH_KEY`（可选 `SYNC_CACHE_DIR`、`SYNC_DOCKER_CONTAINER`）。

---

## 二、Gallery 图片画廊

将多张图片按原始比例排列为杂志式网格布局。

### 用法

图片无需指定宽高，组件自动按原始比例适配每行高度：

```md
<Gallery :row-height="220" :gap="8">

![图片说明](https://example.com/pic1.jpg)

![图片说明](https://example.com/pic2.jpg)

</Gallery>
```

| 属性 | 默认值 | 说明 |
|------|--------|------|
| `row-height` | `220` | 每行目标高度 (px)，为空时自动计算 |
| `gap` | `8` | 图片间距 (px) |

> 图片前后需保留空行，否则不会被解析。

---

## 三、AppCards 应用卡片

将应用/链接以图标卡片网格展示，自动响应式折行，适配深色模式。

### 用法

直接在 Markdown 中写组件即可（组件已全局注册，无需 import）：

```md
<AppCards :links="[
  { text: '学习通', icon: 'https://example.com/xuexitong.png', desc: '多数课程均在此；不要忘记期末考试' },
  { text: 'U校园', icon: 'https://example.com/ucampus.png', desc: '大学英语要用', link: 'https://example.com' },
]" />
```

### 参数说明

| 参数 | 类型 | 默认值 | 说明 |
|------|------|--------|------|
| `links` | array | - | 卡片数组（必填），每项字段见下表 |
| `width` | string | `11em` | 卡片最小列宽，容器放不下时自动折行 |
| `text-lines` | number | `2` | 名称最大显示行数，超出省略 |
| `desc-lines` | number \| `false` | `false` | 描述最大显示行数，超出省略；`false` 不限制 |

`links` 每项字段：

| 字段 | 类型 | 说明 |
|------|------|------|
| `text` | string | 卡片名称 |
| `icon` | string | 图标 URL（`http`/`https` 开头渲染为图片），固定尺寸圆角展示在卡片左侧 |
| `desc` | string | 描述文字，显示在名称下方，灰色小字 |
| `link` | string | 仅允许 `http`、`https` 或站内相对链接；外部链接自动新窗口打开，不填或协议不安全时渲染为普通卡片 |

### 示例

以下数据来自[西邮 Wiki](https://wiki.cooo.site/campus/apps)：

```md
<AppCards width="12em" :desc-lines="2" :links="[
  { text: '菜鸟', icon: 'https://p16.qhimg.com/dr/_72_/t01950c338d20f6ccaa.png', desc: '查快递、身份码取快递；淘宝“我的驿站”小程序也可' },
  { text: '云达人', icon: 'https://p18.qhimg.com/t011e18028f5c93e2a1.png', desc: '洗澡用水；APP 设置使用码，无需手机', link: 'https://example.com' },
]" />
```

### 许可说明

组件改编自 [xupt-wiki/xupt-wiki](https://github.com/xupt-wiki/xupt-wiki)（西邮 Wiki）的 `LinkList` 组件，遵循 [MIT License](https://github.com/xupt-wiki/xupt-wiki/blob/main/LICENCE)，可自由使用、修改、商用。

---

## 四、Flink 友链卡片

批量渲染友情链接卡片，截图背景图 + 圆形头像 + 名称 + 描述的杂志式网格布局，自动适配深色模式。

### 批量渲染（推荐）

在 `<flink>` 和 `</flink>` 之间写列表，一个 `-` 一条：

```markdown
<flink>
  - name: AnTooLot
    link: https://antoolot.top/
    avatar: https://pic.imgdb.cn/i/033pozBkOwFBKXlEQHEDWx.webp
    descr: 我们人品的一切可取之处，都该感谢沉默的教诲。
    siteshot: https://pic.imgdb.cn/i/033pozTuyso0j0PLfxl9LG.webp
</flink>
```

> 容器写法由 `docs/.vitepress/plugins/flink-block.ts` 在构建时解析为组件渲染。

每条支持以下参数：

| 参数 | 必填 | 说明 |
|------|------|------|
| `name` | ✅ | 站点名称 |
| `link` | ✅ | 站点链接，仅允许 `http`、`https` 或站内相对链接，外部链接自动新窗口打开 |
| `avatar` | ❌ | 头像图片链接，圆形展示 |
| `descr` | ❌ | 站点描述（也兼容 `desc`），最多两行 |
| `siteshot` | ❌ | 友链卡片背景图链接，按 16:9 比例裁剪展示 |

### 单张卡片

任意 Markdown 页面可直接用 `<flink>` 标签生成单张卡片：

```markdown
<flink name="站点名称" link="https://example.com/" avatar="头像链接" siteshot="背景图链接" desc="描述"></flink>
```

多个连续书写（中间不要空行）自动排布为网格卡片。

### 布局说明

- 桌面端 4 列、平板 3 列、手机 2 列，按容器宽度自动折行
- 背景图固定 **16:9** 比例，移动端等比缩小
- 悬停时名称变为主题色，背景图轻微放大并加深阴影
- 头像或背景图加载失败自动隐藏，不破坏卡片布局

---

## 五、贡献者自动识别

每条文档底部会自动显示 Git 贡献者头像。由 `docs/.vitepress/scripts/gen-contributors.mjs` 在构建前通过 `git log` 生成 `contributors.json`。

无需手动配置，每次 `npm run build` 或 `npm run dev` 自动执行。

如需为资料整理、线下供稿等非 Git 提交者额外署名，可在 Markdown frontmatter 中添加 `contributors`：

```yaml
---
contributors:
  - name: 张三
  - name: Li Si
    github: lisi
  - name: 王五
    avatar: https://example.com/avatar.png
---
```

每个贡献者支持以下参数：

| 参数 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `name` | string | 是 | 展示名称，也会用于匹配 `contributors-mapping.json` |
| `github` | string | 否 | GitHub 用户名，可写 `lisi` 或 `@lisi` |
| `email` | string | 否 | 仅在构建阶段用于匹配 `contributors-mapping.json`，不会写入公开前端数据 |
| `avatar` | string | 否 | 自定义头像地址，优先级高于 GitHub 头像 |

简写 GitHub 用户名时也可以使用：

```yaml
---
contributors: ['@lisi', 张三]
---
```

手动填写的贡献者会与 Git 贡献者合并展示。若额外贡献者与 Git 自动识别结果指向同一人，会优先使用 frontmatter 中填写的 `name`、`avatar`、`github` 等展示信息，并隐藏重复的 Git 自动识别结果。

如果额外贡献者未填写 `github` 或 `avatar`，会尝试通过 `docs/.vitepress/contributors-mapping.json` 按 `name`、`email` 或 `github` 补全。例如：

```json
{
  "黎蛰": { "github": "wodeshouji", "avatar": "https://example.com/avatar.webp" }
}
```

此时文章只需写：

```yaml
---
contributors:
  - name: 黎蛰
---
```

最终会展示为 `黎蛰`，链接到 GitHub 用户 `wodeshouji`，并使用映射中的头像。

关联配置：

- `docs/.vitepress/contributors-mapping.json`——在构建阶段按姓名、邮箱或 GitHub 用户名补全展示信息；邮箱不会进入公开产物

---

## 六、页面历史

普通文档页底部会自动显示“页面历史”，用于查看当前文章对应的 Git 提交记录。

### 展示内容

页面历史位于评论区之后，默认收起。点击“查看完整历史”后，可以看到每次提交的：

- 短哈希值，链接到 GitHub 对应提交页面
- 提交信息
- 编辑人，链接到其 GitHub 主页
- 编辑时间，格式为 `2026年10月1日 22:38`

示例：

```text
8dc8cc1 修订: 医疗保险的原文件名 LucasAndrew 于 2026年10月1日 22:38
```

“页面历史”本身是二级标题，会自动出现在桌面端右侧的本页目录中。页面历史展开区域使用内嵌折叠卡片，提交哈希值使用独立块样式展示。

### 数据生成

构建前由 `docs/.vitepress/scripts/gen-contributors.mjs` 执行 Git 查询，为每篇 Markdown 文章生成对应的历史数据：

```text
docs/.vitepress/history.json
```

脚本使用 `git log --follow`，因此文章经过文件名修改或路径迁移后，仍会继续追踪原文件的提交历史。该文件和 `contributors.json` 一样属于构建产物，已加入 `.gitignore`，不会提交到仓库。

每次执行以下命令时都会重新生成：

```bash
npm run dev
npm run build
```

### 编辑人映射

编辑人的 Git 提交名称会通过 `docs/.vitepress/contributors-mapping.json` 映射到 GitHub 用户名和头像。匹配支持：

- Git 提交名称
- GitHub noreply 邮箱中的用户名
- 映射项中的 GitHub 用户名

例如：

```json
{
  "LucasAndrew": {
    "github": "LucasAndrew0120",
    "avatar": "https://example.com/avatar.png"
  }
}
```

如果找不到映射，仍会显示 Git 提交中的原始编辑人名称，但不会生成 GitHub 主页链接。

关联文件：

- `docs/.vitepress/scripts/gen-contributors.mjs`——生成贡献者和页面历史数据
- `docs/.vitepress/history.json`——构建时生成的页面历史数据
- `docs/.vitepress/theme/components/GitHistory.vue`——页面历史前端组件
- `docs/.vitepress/contributors-mapping.json`——编辑人 GitHub 映射

---

## 七、Twikoo 评论

普通文档页底部使用 [Twikoo](https://twikoo.js.org/) 提供评论功能。首页和 `layout: page` 的页面不会显示评论区。

部署 Twikoo 后，在构建环境中设置服务地址：

```dotenv
VITE_TWIKOO_ENV_ID=https://twikoo.quters.top
```

本地开发时可复制仓库根目录的 `.env.example` 为 `.env.local` 并填写地址。环境变量变更后需要重启开发服务器；未配置该变量时不显示评论区。

如需在某篇普通文档中关闭评论，可在 frontmatter 中添加：

```yaml
---
comments: false
---
```

Twikoo 客户端采用动态加载，不参与服务端渲染，也不会进入站点首屏主包。

---

## 八、美食评分卡片

`<FoodCards>` 将美食条目渲染为「封面 + 名称 + 平均分 + 星级选择器 + 评价按钮」的卡片，点「评价」弹出详情窗口，内含地点、人均、推荐、多图、聚合评分与该店铺的 Twikoo 评论。评分复用 Twikoo 存储：提交评论时自动在正文前拼上 `[rating:n]` 标记，前端解析后统计平均分，评论列表中的标记会渲染成星级徽章。

> 依赖 Twikoo：未配置 `VITE_TWIKOO_ENV_ID` 时卡片仍可浏览，但打分提交与评论区不可用。

### 用法

组件已全局注册，直接在 Markdown 中写标签即可：

```md
<FoodCards />
```

### 数据文件

条目写在 `docs/.vitepress/theme/components/food-data.js`，在 `FOODS` 数组中追加：

```js
{
  id: 'xicaochang-kfc',
  name: '肯德基（西操场店）',
  cover: 'https://pic1.imgdb.cn/i/xxxx.webp',
  gallery: ['https://pic1.imgdb.cn/i/xxxx.webp'],
  category: 'inside',
  campus: 'h',
  location: '西操场下餐饮商铺',
  price: '¥15-40',
  tags: ['快餐', '炸鸡'],
  recommend: '套餐、全家桶',
  desc: '一句话介绍。'
}
```

| 字段 | 必填 | 说明 |
|------|------|------|
| `id` | ✅ | 唯一标识，决定评论归属（`/food/<id>`）。**上线后不可修改**，否则历史评论与评分会丢失 |
| `name` | ✅ | 卡片标题、弹窗标题 |
| `cover` | ❌ | 卡片封面，缺省时显示名称首字占位 |
| `gallery` | ❌ | 弹窗多图，兼容 `photos` 字段；留空时回退为 `cover` 单图 |
| `category` | ❌ | 分组依据，取值为下表分类键；未匹配时归入「其他」 |
| `campus` | ❌ | 校区键（`h` 黄岛 / `s` 市北 / `l` 临沂），用于筛选与标签 |
| `location` | ❌ | 美食地点，显示在卡片与弹窗 |
| `price` | ❌ | 人均，仅弹窗展示 |
| `recommend` | ❌ | 推荐菜，仅弹窗展示 |
| `tags` | ❌ | 标签数组，渲染为徽章 |
| `desc` | ❌ | 简介，同时参与搜索匹配 |
| `coord` | ❌ | 高德 GCJ02 坐标 `[经度, 纬度]`，用于美食地图标记；缺省时该条不出现在地图上 |

### 分类键

在 `FOOD_CATEGORIES` 中维护，顺序即分组展示顺序：

| 键 | 名称 |
|----|------|
| `canteen` | 校内食堂 |
| `inside` | 校内店铺 |
| `outside` | 校外周边 |
| `night` | 夜市小吃 |
| `dessert` | 饮品甜点 |
| `takeout` | 外卖 |

### 交互说明

- 顶部为分类筛选（带条目数）与校区下拉、关键词搜索（匹配名称、地点、标签、简介）
- 卡片上方内嵌 `<FoodMap>` 美食地图：按 `coord` 绘制高德标记（深蓝＝市北、浅蓝＝黄岛），点击标记直接打开详情弹窗；切换分类、校区或搜索时地图同步筛选
- 地图使用与校园地图相同的高德 Web JS API key（`amap-loader.js`），因此需要把站点域名加入高德控制台白名单；localhost 预览时底图可能因域名限制而不显示，线上正常
- 卡片星级选择器：未选中 `#93d5dc`，选中 `#1781b5`；平均分星星同色系
- 选星后打开详情，填写 Twikoo 要求的昵称、邮箱，可点「只提交评分」直接保存；也可写评论，由 Twikoo 一并提交评分与文字
- 同一访客的选择记在 `localStorage`（键 `qutwiki:food-ratings`），用于回显；防刷分能力弱，同一账号可重复评分
- 评分聚合按每 40 个条目一批请求，单批最多翻 5 页（每页 100 条），超出部分不计入平均分

### 图片要求

`cover`、`gallery` 必须是 `https://` 直链（与校园地图的 `photos` 一致），不支持 QQ 群号等缩写形式。

---

## 九、Frontmatter 扩展配置

QUTWiKi 在 VitePress 原生 frontmatter 之外新增以下配置项：

```yaml
---
wordCount: false
comments: false
contributors:
  - name: 张三
---
```

| 配置项 | 类型 | 默认 | 说明 |
|--------|------|------|------|
| `wordCount` | boolean | `true` | `false` 关闭字数统计与阅读时间 |
| `comments` | boolean | `true` | `false` 关闭当前文档的 Twikoo 评论区 |
| `contributors` | array/string | 自动读取 Git 提交者 | 额外添加本文贡献者，支持姓名、GitHub 用户名和头像 |
| `pageExport` | boolean | `true` | `false` 关闭当前文档页尾的导出区（PNG / PDF / 二维码卡片） |

---

## 十、全站公告横条

网站支持在顶部导航栏下方显示一条全站公告，适合发布维护通知、重要提醒或临时消息。公告会显示在所有页面，并自动适配桌面端和移动端。

编辑 `docs/.vitepress/theme/announcement.ts`：

```ts
export const siteAnnouncement = {
  message: '这里填写全站消息',
  background: '#176b87',
  color: '#fff',
}
```

| 配置项 | 类型 | 说明 |
|--------|------|------|
| `message` | string | 公告文字；设为空字符串 `''` 时隐藏公告横条 |
| `background` | string | 横条背景色，支持十六进制、RGB 等合法 CSS 颜色值 |
| `color` | string | 公告文字颜色，支持任意合法 CSS 颜色值 |

修改配置后需要重新构建或重启开发服务器。移动端遇到过长消息时会以省略号收束，避免撑高顶栏；建议公告内容保持简短。

---

## 十一、图床资源批量下载与本地化

站点图片目前托管在第三方图床（`pic1.imgdb.cn`、`pic.imgdb.cn`）。若图床失效、需要整体备份或迁移到自建存储，可用 `docs/scripts/images.mjs` 一键抓取并精确替换链接。

脚本零第三方依赖，基于 Node 18+ 内置 `fetch`，适用于任意 VitePress（或一般 Markdown）仓库。

### 三个命令

```bash
npm run images:check      # 体检：并发探测所有图床链接是否有效
npm run images:download   # 下载：抓取全部图片到 docs/public/images/
npm run images:rewrite    # 替换：把图床链接改写为本地路径
```

每个命令都支持：

| 参数 | 说明 |
|------|------|
| `--dry` | 预演，只统计不写盘（下载不落文件、替换不修改源文件） |
| `--concurrency N` | 并发数，默认 `8` |

典型流程：

```bash
npm run images:check -- --dry          # 先看看有没有失效链接
npm run images:download                # 抓取图片（已存在的自动跳过）
npm run images:rewrite -- --dry        # 预览将要替换的位置
npm run images:rewrite                 # 确认无误后执行替换
```

> 两个命令均可重复执行：已下载的文件会跳过，已替换的链接不会被二次处理。

### 迁移到别的仓库

只需修改 `docs/scripts/images.mjs` 配置区的 `SRC_HOSTS`（图床域名），其余无需适配：

```js
// 需要抓取的图床域名（可写多个）。只处理这些域名的图片。
const SRC_HOSTS = ['pic1.imgdb.cn', 'pic.imgdb.cn']
```

替换后的路径统一走根路径前缀，与仓库、域名解耦。例如：

```
https://pic1.imgdb.cn/i/0349E4NqLje1oLHNowvJ4R.png
  →  /images/pic1.imgdb.cn/0349E4NqLje1oLHNowvJ4R.png
```

本地路径保留原始 `host/文件名` 结构，因此多个图床的图片不会重名冲突；换域名或换仓库时内容文件完全不用改。

### 覆盖范围与行为

- 扫描 `docs/` 下的 `.md`、`.markdown`、`.vue`、`.html`、`.ts`、`.js`、`.mjs`、`.json`、`.yml` 文件
- 自动跳过 `node_modules`、`dist`、`cache`、`vendor` 和 `.git` 目录
- 识别带 `png/jpg/jpeg/gif/webp/svg/bmp/avif/ico/tiff` 扩展名的绝对 URL，支持查询串
- 替换时同步删除指向源图床的 `dns-prefetch` / `preconnect` 提示（图片已本地化，无需预连接远端）
- 非图床域名的图片（如 `example.com`、`qhimg.com`）不受影响

### 本地图片目录

抓取结果存放在 `docs/public/images/`，构建时会原样复制进站点产物，通过 `/images/...` 直接访问，无需额外配置。

---

## 十二、构建脚本

项目根目录的 `build.ps1` 一键构建并启动开发服务器：

```powershell
./build.ps1
```

流程：生成贡献者数据 → `npm run build` → 自动选取一个未被占用的随机端口 → 清理该端口旧进程 → `npm run dev`

端口由 `docs/.vitepress/scripts/free-port.mjs` 在 5000–60000 范围内随机探测可用端口，避免固定在某个可能被系统保留或占用的端口上。启动后控制台会打印实际监听地址，也可用 `./build.ps1 -Port 5173` 指定端口。

`npm run build:fresh` 会忽略本地 `docs/.http_cache/` 的有效期并重新请求同步服务，但服务端仍按自身缓存和限流策略处理，不提供强制绕过缓存的参数。

---

## 十三、首页海报卡片

`<PosterCards>` 用于在首页 features 下方插入海报图。桌面端优先取 **横版** 图、移动端优先取 **竖版** 图，两套图片通过原生 `<picture>` 自动切换，SSR 无闪烁。组件会读取图片实际宽高比，同一行的卡片按等高“对齐铺满”排版，横版、竖版混排也不会被裁切。

### 用法

组件已全局注册，在 `docs/index.md` 的 frontmatter 之后写标签即可：

```md
<PosterCards />
```

也可在任意页面内联传入数据：

```md
<PosterCards title="推荐海报" :row-height="300" :gap="20" :items="[
  { desktop: 'https://example.com/poster-16x9.webp', mobile: 'https://example.com/poster-9x16.webp', title: '标题', description: '描述', author: '作者', date: '2026-01-01', href: '/' },
  { desktop: 'https://example.com/poster-landscape.webp', orientation: 'landscape', title: '只有横版' },
  { mobile: 'https://example.com/poster-portrait.webp', orientation: 'portrait', title: '只有竖版' },
]" />
```

### 参数说明

| 参数 | 类型 | 默认值 | 说明 |
|------|------|--------|------|
| `items` | array | `POSTERS` | 海报数组，缺省读取数据文件 |
| `title` | string | 空 | 海报区标题，留空不显示 |
| `row-height` | number \| string | `320` | 每行海报的目标高度，组件据此计算每张卡片宽度；视口越宽，一行容纳越多 |
| `gap` | number \| string | `20` | 卡片间距 |

### 数据文件

海报写在 `docs/.vitepress/theme/components/poster-data.js`，在 `POSTERS` 数组中追加：

```js
{
  desktop: 'https://example.com/poster-16x9.webp',
  mobile: 'https://example.com/poster-9x16.webp',
  image: 'https://example.com/poster.webp',
  ratio: 16 / 9,
  orientation: 'landscape',
  title: '海报标题',
  description: '一句话描述。',
  author: 'QUTWiKi',
  date: '2026-01-01',
  href: '/start/preface/introduction',
}
```

| 字段 | 必填 | 说明 |
|------|------|------|
| `desktop` | ❌ | 桌面端图片（建议横版 16:9） |
| `mobile` | ❌ | 移动端图片（建议竖版 9:16） |
| `image` | ❌ | 通用兜底图，`desktop` / `mobile` 都缺省时使用 |
| `ratio` | ❌ | 图片宽高比（如 `16 / 9`、`9 / 16`），图片加载前先按此占位排版 |
| `orientation` | ❌ | `'landscape'` 或 `'portrait'`，等价于填写对应比例的 `ratio` |
| `title` | ❌ | 海报标题 |
| `description` | ❌ | 描述文字 |
| `author` | ❌ | 作者，与日期同行展示 |
| `date` | ❌ | 创作日期，原样展示 |
| `href` | ❌ | 标题跳转链接，仅允许 `http`、`https` 或站内相对链接；外部链接自动新窗口打开 |

> `desktop`、`mobile`、`image` 至少提供其一。只提供横版或只提供竖版时，组件会自动按图片实际比例排版。

### 展示说明

- 断点 `768px`：视口 ≥ 768px 优先取 `desktop` 图，否则优先取 `mobile` 图；缺省时回退到 `image` 或另一张
- 组件读取每张图片的实际宽高比，按 `row-height` 计算每行卡片的宽度，使同一行海报等高、整行铺满（类似相册瀑布流对齐）
- 横版、竖版海报可混排：横版占更宽、竖版更窄，互不裁切；单独一张只会按目标高度显示，不会被强行拉伸
- 点击海报图片会打开全站图片查看器，支持缩放、拖拽，多张海报可左右切换
- 配置 `href` 时，点击标题跳转到对应链接（外链自动新窗口打开）
- 悬停时卡片轻微上浮、图片放大、边框变主题色

### 图片要求

`desktop`、`mobile`、`image` 需为 `https://` 直链或 `/` 开头的站内 `public` 路径。

---

## 十四、站内 AI 问答（RAG）

搜索框即问答入口。在任意页面按 `Ctrl + K`（或点击导航栏「搜索」），输入一句自然语言问题后回车，
弹窗顶部会给出基于本站文章的回答，并标注原文出处；**原来的站内搜索结果保留在下方**，AI 不可用时
可以继续当普通搜索用。

### 使用方式

| 操作 | 结果 |
|------|------|
| 输入提问句（含「怎么 / 如何 / 在哪 / 是什么 / 为什么 / 吗 / ？」等）后回车 | 顶部出现 AI 回答，下方照常列出站内结果 |
| 输入关键词（如「校园卡」）后回车 | 与原生搜索一致，直接进入选中的页面 |
| `Ctrl / ⌘ + Enter` | 强制走 AI，不看是否为提问句 |
| 点击回答里的 `[1]` 角标或底部参考条目 | 站内跳转到对应文章，并精准落到引用所在的正文行（目标会短暂高亮） |
| 点击回答里的 `[图1-2]` 角标 | 跳转到原文中的那张图片，而不是打开图床原图 |
| 「重新生成」/「收起」 | 重新提问 / 折叠答案，留出空间看搜索结果 |
| `Esc` | 关闭弹窗（原生逻辑不变） |

回答流式输出，同一会话内缓存相同问题；移动端可点击「问 AI」。AI 请求失败不影响普通搜索。

### 工作方式

```text
搜索框（RagSearch.vue）
  └─ POST /api/rag/ask
       ├─ 智谱 embedding-3 编码问题
        ├─ 向量优先检索 + BM25 关键词补充（默认取 6 条）
       ├─ 系统提示词 + 资料 + 问题 交给生成模型
       └─ LongCat（失败降级 DeepSeek），SSE 流式返回
```

检索和生成在服务端完成，**前端不持有密钥**。语料来自本站文章、表格等内容，提示词要求根据检索资料作答，资料不足时明确说明；答案仍需以引用原文为准。

构建时为正文块生成 `#L<源文件行号>` 锚点，为图片生成 `#img-<地址哈希>-<行号>` 锚点。点击引用可跳到原文对应位置并短暂高亮。

### 索引自动更新

索引更新与站点构建使用**两个独立的 GitHub Actions 工作流**。向 `contribute` 推送语料或 RAG 脚本变更后，「更新 RAG 索引」自动执行：

```text
同步腾讯表格 → 清洗语料、重新切片 → 与线上索引比较
  ├─ 向量化文本不变：复用旧向量，更新行号等元数据
  ├─ 新增或变化：调用智谱 embedding-3 生成向量
  └─ 已删除：从新索引移除
        ↓
校验完整新索引 → 受限 SSH 上传 → 切换版本并重启服务
```

切片由 Actions 中的 Python 脚本完成，智谱只负责向量化。缓存依据**实际输入文本、模型、维度和预处理版本**，不依赖可能随插入段落而变化的 chunk 序号。编写者只需修改原文，无需手动维护 chunks。

服务器使用 `chunks.jsonl`、`vectors.npy` 和 `manifest.json` 组成的文件索引。切片、比较和组装都在 Actions 执行，服务器只负责传输、校验和加载。以约 230 块、1024 维计算，向量文件约 0.9 MiB，完整索引约 1.8 MB，更新负担很小。

发布使用专用密钥和低权限账号，只允许读取索引、上传候选版本和调用固定发布器。版本校验与发布锁防止过期任务覆盖新索引；服务重启或健康检查失败时自动回滚。发布会短暂影响 AI 问答，旧版本保留供回滚，需定期清理。

仅修改外部腾讯文档时，需要手动运行「更新 RAG 索引」；每次流程都会重新同步表格，同步失败则停止发布。

### 相关文件

| 文件 | 作用 |
|------|------|
| `docs/.vitepress/theme/components/RagSearch.vue` | 把 AI 卡片注入原生搜索弹窗，接管提问型查询的回车 |
| `docs/.vitepress/plugins/source-lines.ts`、`docs/.vitepress/theme/line-anchors.ts` | 生成正文与图片锚点，处理定位高亮 |
| `code/rag/extract.py`、`build_index.py` | 抽取切片、复用向量并生成新索引 |
| `code/rag/ssh-gateway.py`、`deploy-index.sh` | 受限传输、版本切换与失败回滚 |
| `.github/workflows/rag-index.yml` | 独立的索引更新工作流 |

生产环境由 nginx 将同源 `/api/rag/*` 反代到问答服务；本地开发可通过 `RAG_API_TARGET` 指定后端，默认 `http://127.0.0.1:9010`。

### 部署与维护

索引工具位于本站 `code/rag/`，问答后端仍由 `D:\code\RAG` 单独维护。账号安装、Actions Secrets、本地构建与排障见 [RAG 索引维护说明](https://github.com/QUT-Lib/QUT-WiKi/blob/contribute/code/rag/README.md)。

| 场景 | 操作 |
|------|------|
| 看服务状态 | `ssh baimaoyun "systemctl status qutwiki-rag"` |
| 看日志 | `ssh baimaoyun "journalctl -u qutwiki-rag -n 50 --no-pager"` |
| 重启 AI | `ssh baimaoyun "systemctl restart qutwiki-rag"`；暂停或恢复时将 `restart` 换为 `stop` 或 `start` |
| 改后端代码或提示词 | 在 `D:\code\RAG` 修改后运行 `.\deploy\publish.ps1 -SkipIndex` |

> 1Panel 重新保存站点配置可能覆盖 `/api/rag/` 反代，出现 404 时检查 nginx 配置。暂停 AI 服务不影响原生搜索。

### 限额与防护

问答接口由反代令牌与防火墙限制访问；每个 IP 每分钟最多 12 次问答，全局最多 4 个并发。单次提问不超过 200 字，请求体不超过 64 KiB。

---

## 十五、页尾导出（PNG / PDF / 二维码卡片）

每个文档页页尾（贡献者信息下方、上一篇/下一篇导航上方）提供「导出本页」区域，把**本页正文**导出为长图、PDF，或生成带标题与描述的二维码分享卡片。首页与 `layout: page` 的页面不显示。

### 三个按钮

| 按钮 | 产物 | 说明 |
|------|------|------|
| 导出 PNG | `QUTWiKi-<标题>-<日期>.png` | 整页正文长图，860px 宽、2 倍像素比 |
| 导出 PDF | `QUTWiKi-<标题>-<日期>.pdf` | A4 纵向分页，页脚带站名、原文链接与页码 |
| 二维码 | 弹窗预览 | 卡片含标题、描述与网址二维码，可下载卡片、仅二维码或复制链接 |

### 导出内容

- 品牌条 + 正文全文 + 页脚（网址二维码 + 原文链接 + 导出时间）。
- 固定浅色排版，不受当前页面深色模式影响。
- 导出前会清洗正文：去掉标题锚点、代码复制按钮、浏览量占位与脚本；`<details>` 默认展开；`iframe`、`canvas` 等无法栅格化的内容替换为说明块；链接转为绝对地址。
- 不是整页截图：只导出正文区域，不含导航栏、侧边栏、目录、评论与页面历史。

### PDF 分页规则

- 每页 3 倍像素比（约 2580×3651 px）并无损嵌入，保证文字与图片清晰。
- **按块分页**：只在段落、图片、表格、代码块之间断页，图片与图组不会被切成两半。
- 单个块高于一页时：图片类（含图组条目）自动等比缩到一页内。
- 当前页剩余空间 ≥ 35% 时，图片类块会缩放填充当页，减少整页留白。
- 超长表格等非图片块退化为按高度切片。
- 标题不会单独留在页尾，自动挪到下一页开头。

### 二维码卡片

- 卡片内容：品牌行 + 页面标题 + 页面描述（最多 6 行）+ 网址二维码 + 原文链接 + 导出时间。
- 描述取页面 `description`（缺失时回退到 `<meta name="description">`），并自动去掉「标题：」前缀与「— 青岛理工大学 Wiki（QUTWiKi）」后缀。
- 卡片 720px 宽、3 倍像素比，文件名为 `QUTWiKi-<标题>-<日期>.card.png`。

### 配置

| 配置 | 说明 |
|------|------|
| frontmatter `pageExport: false` | 单页关闭导出区 |
| `VITE_EXPORT_IMAGE_PROXIES` | 图片代理模板，多个用逗号分隔，`{url}` 为占位符；默认 `https://images.weserv.nl/?url={url}` |

```dotenv
# .env.local：自建带 CORS 头的图片代理，让图床图片全部内嵌进导出件
VITE_EXPORT_IMAGE_PROXIES="/api/image-proxy?url={url}"
```

### 图片跨域限制

导出件需要把图片内联为 data URL，因此图片必须允许跨域读取。`pic1.imgdb.cn` 及其跳转目标（`wkphoto.cdn.bcebos.com`、`files.superbed.cn`）不返回 `Access-Control-Allow-Origin`，这些图片在导出件中会显示为「图片未内嵌：说明 + 原图地址」占位块；配置自建图片代理后即可全量内嵌。

### 实现与依赖

纯浏览器端实现，无后端、无截图服务。依赖在点击按钮时才动态加载，不进入首屏主包，也不参与服务端渲染：

| 依赖 | 作用 |
|------|------|
| `html-to-image` | 把克隆出的正文 DOM 渲染为 SVG foreignObject 再栅格化为 canvas |
| `jspdf` | A4 分页与页脚文字 |
| `qrcode` | 生成当前页 URL 的二维码 |

相关文件：

- `docs/.vitepress/theme/components/PageExport.vue`——导出区组件（按钮、弹窗、渲染与分页逻辑）
- `docs/.vitepress/theme/MyLayout.vue`——在 `doc-footer-before` 插槽挂载导出区
