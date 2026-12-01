# 品牌和 banner 提示词

## 基本信息

| 项 | 内容 |
|---|---|
| 名称 | Oh My Kiddo（只用英文名，不再用「养娃不慌」） |
| 仓库名 | oh-my-kiddo |
| 副标题 | 0–3 岁有据可查的养娃手册 |
| 一句话 | 孩子半夜发烧、咳到吐、磕了头，每个问题一条结论：怎么做、花多少、证据多硬、原文在哪 |
| 气质 | 安心、明亮、温暖、可信，像一个靠谱的朋友，不像医院也不像母婴广告 |

### 配色

| 用途 | 颜色 | 色值 |
|---|---|---|
| 底色 | 奶油白 | `#FFF8EE` |
| 主色 | 晴空蓝（安心、可信） | `#5B9BD5` |
| 辅色 | 杏橙（温暖、陪伴） | `#F4A261` |
| 点缀 | 薄荷绿（「没事了」的感觉） | `#7FC8A9` |
| 文字 | 深灰蓝 | `#2E3A4B` |

明亮为主，**不用黑底、深色底**。

### 字体（都可免费商用）

- 标题「Oh My Kiddo」：Nunito ExtraBold（圆润，SIL OFL 许可）；想和中文副标题一个家族，就用思源黑体 Heavy（Source Han Sans，SIL OFL 许可）
- 副标题、正文：思源黑体 Regular / Medium

### 画面里不要出现

- **红十字标志**：在国内受《红十字会法》保护，不能随便用；
- 听诊器、白大褂、医院标志：本书没有医生审核，画面不能暗示医生背书；
- 真实品牌的药瓶、奶粉罐、母婴产品；
- 写实的孩子正脸：容易显得假，也避免像在用真实孩子的肖像；
- 模型乱生成的文字，包括假中文和乱码英文。**标题文字建议出图后自己加。**

## 要做的四张图

| 图 | 尺寸 | 放在哪 |
|---|---|---|
| ① README 横幅 | 1600 × 500（3.2:1） | `docs/brand/banner.png`，README 顶部 |
| ② 社交预览图 | 1280 × 640（2:1） | 仓库 Settings → Social preview，链接分享到微信、推特时显示 |
| ③ 方形标志 | 1024 × 1024 | 组织头像、小工具图标 |
| ④ 小图标 | 由 ③ 缩成 64 × 64 和 32 × 32 | 以后的网页、小工具 |

①② 的**左边 45% 留空**，用来放标题文字；画面主体放在右边。

## 推荐做法

1. 用下面的提示词出**不带文字**的底图，每个方向出 4 张挑 1 张。
2. 在 Figma、Canva 或稿定设计里加字：
   - 大字「Oh My Kiddo」，深灰蓝 `#2E3A4B`；
   - 副标题「0–3 岁有据可查的养娃手册」，思源黑体 Medium，晴空蓝 `#5B9BD5`；
   - 社交预览图再加一行小字：「194 个问题 · 每条都有出处 · CC BY 4.0」。
3. 导出 PNG。横幅控制在 500 KB 以内，README 加载会快一些。

标题是英文，大多数图像模型能写对；中文副标题要能写对中文的模型（比如即梦 / 豆包 Seedream、GPT 的图像模型）。可以试最后一节「带字版」，但要逐字检查。

---

## 方向 A：晨光插画（推荐）

清晨的家里，大人抱着刚睡醒的孩子，桌上摊着一本写满便签的手册，窗外天刚亮。意思是：熬过了一夜，心里有底了。

**英文提示词（README 横幅 / 社交预览图）**

```
A warm, bright flat illustration for a parenting handbook banner. Early morning soft sunlight through a window in a cozy home. On the right side, a calm parent seen from behind or in gentle side view, holding a sleepy toddler (about 2 years old, face turned away or simplified, no detailed face), relaxed posture. On a wooden table nearby: an open handbook with colorful sticky-note tabs, a digital thermometer, a small cup of water, a soft toy. Gentle sense of relief and calm. Color palette: cream white background #FFF8EE, sky blue #5B9BD5, apricot orange #F4A261, mint green #7FC8A9, soft shadows. Clean vector style with subtle paper grain texture, rounded shapes, lots of breathing room. Left 45% of the image is empty soft cream background with a faint warm light gradient, reserved for title text. No text, no letters, no logos, no red cross, no medical uniforms, no stethoscope.
```

Midjourney 加：`--ar 16:5 --style raw --no text, letters, watermark, red cross`（社交预览图改成 `--ar 2:1`）

**中文提示词**

```
为一本育儿手册设计的横幅插画，温暖明亮的扁平风格。清晨柔和的阳光从窗户照进温馨的家。画面右侧，一位神情放松的家长抱着刚睡醒的两岁左右的孩子，孩子脸朝向家长、不画清五官。旁边的木桌上摊着一本贴满彩色便签的手册、一支电子体温计、一小杯水、一个毛绒玩具。整体传达「熬过了一夜、心里有底了」的安心感。配色：奶油白底 #FFF8EE、晴空蓝 #5B9BD5、杏橙 #F4A261、薄荷绿 #7FC8A9，阴影柔和。干净的矢量插画，圆润造型，带一点纸张颗粒，留白充足。画面左侧 45% 是干净的奶油色渐变背景，留给标题文字。不要任何文字、字母、标志，不要红十字，不要白大褂和听诊器。
```

## 方向 B：极光毛玻璃

明亮的极光渐变背景上，漂浮几张半透明的毛玻璃卡片，每张卡片上是一个线条图标：体温计、奶瓶、创可贴、月亮、疫苗本、勾号。现代、干净，像一个可靠的工具。

**英文提示词**

```
Bright, airy abstract banner. Soft aurora gradient background flowing from cream white to pale sky blue, light apricot and mint green, luminous and cheerful (not dark). On the right side, 5 to 6 floating frosted-glass cards (glassmorphism) with soft blur, thin white borders and gentle shadows, arranged in a loose staggered cluster at slightly different depths. Each card holds one simple rounded line icon in sky blue #5B9BD5 or apricot #F4A261: a thermometer, a baby bottle, a band-aid, a crescent moon, a small notebook, a check mark. Subtle light reflections, calm and trustworthy mood, modern UI aesthetic, high resolution. Left 45% of the image is clean soft gradient, reserved for title text. No text, no letters, no logos, no red cross, no hospital imagery.
```

**中文提示词**

```
明亮通透的抽象横幅。柔和的极光渐变背景，从奶油白流向浅天蓝、浅杏橙、薄荷绿，明快不压抑，不要深色。画面右侧漂浮 5 到 6 张毛玻璃质感的半透明卡片，带柔和模糊、细白边和轻微投影，错落分布、前后有层次。每张卡片里一个圆润的线条图标，颜色用晴空蓝 #5B9BD5 或杏橙 #F4A261：体温计、奶瓶、创可贴、弯月、小本子、勾号。轻微光泽反射，安心可信，现代界面风格，高清。画面左侧 45% 是干净的柔和渐变，留给标题文字。不要任何文字、字母、标志，不要红十字，不要医院元素。
```

## 方向 C：手册拼贴

俯拍一本摊开的手册，页面上贴着便签、标签、勾号和小插图，像家长自己一条条整理、一条条核对过的笔记。突出「有据可查」。

**英文提示词**

```
Top-down flat lay illustration on a cream background #FFF8EE. On the right side, an open spiral-bound handbook with neatly organized pages: colorful index tabs on the edge, sticky notes in sky blue, apricot and mint, small hand-drawn icons (thermometer, spoon, moon, band-aid, bottle), green check marks, tiny reference tags and paper clips, a pencil lying beside it. Pages show only abstract lines and blocks instead of readable text. Warm, tidy, trustworthy, slightly playful hand-drawn style with soft shadows. Left 45% is clean empty cream background reserved for title text. No readable text, no letters, no logos, no red cross.
```

**中文提示词**

```
奶油色背景 #FFF8EE 上的俯拍平铺插画。画面右侧是一本摊开的线圈手册，排得整整齐齐：页边贴着彩色索引标签，页面上贴着晴空蓝、杏橙、薄荷绿的便签，画着体温计、小勺、月亮、创可贴、奶瓶这些手绘小图标，有绿色勾号、小小的出处标签和回形针，旁边放着一支铅笔。页面上只有抽象的线条和色块，不要能读出来的字。温暖、整洁、可信，带一点俏皮的手绘风格，阴影柔和。画面左侧 45% 是干净的奶油色空白，留给标题文字。不要任何文字、字母、标志，不要红十字。
```

## 方形标志

简单、缩到 32 像素还能认出来。

**英文提示词**

```
Minimal flat logo mark, centered on a solid cream background #FFF8EE. A rounded shape that combines a small sprouting leaf and a gentle check mark, suggesting "calm, growing, verified". Two colors only: sky blue #5B9BD5 and apricot #F4A261. Thick, smooth geometric strokes, friendly rounded corners, no gradients, no text, no letters, no medical cross. Must remain recognizable at 32x32 pixels. Vector style, high contrast, generous padding.
```

**中文提示词**

```
极简扁平的标志图形，居中放在纯奶油色背景 #FFF8EE 上。把一片刚发芽的小叶子和一个柔和的勾号合成一个圆润的图形，意思是「安心、成长、核对过」。只用两种颜色：晴空蓝 #5B9BD5 和杏橙 #F4A261。线条粗、顺滑、几何感，转角圆润，不要渐变，不要文字和字母，不要医疗十字。缩到 32×32 像素也要能认出来。矢量风格，对比清楚，四周留白充足。
```

## 带字版（中文副标题只给能写对中文的模型）

在方向 A、B、C 任意一条提示词后面，把「不要任何文字」那句换成：

```
画面左侧用圆润的粗体无衬线英文写标题「Oh My Kiddo」，深灰蓝色 #2E3A4B；下面一行较小的中文「0–3 岁有据可查的养娃手册」，晴空蓝色 #5B9BD5。除这两行外不要任何其他文字。文字清晰、排版居左、留白充足。
```

出图后逐字检查有没有错字、多字、笔画乱掉；有一点不对，就改用「不带字底图 + 自己加字」。
