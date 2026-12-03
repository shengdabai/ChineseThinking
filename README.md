# ChineseThinking

[中文](#中文)

Practice how everyday Chinese phrases are put together instead of translating word by word. ChineseThinking pairs a library of short lessons with scenario-based AI chat, daily challenges, and a review page for mistakes. The built-in lessons are the fastest way to try it.

## Try a lesson without an account or API key

With Node.js 24 and npm installed, run from the repository root:

```bash
npm ci
npm run dev -- --hostname 127.0.0.1
```

Open [the lesson library](http://127.0.0.1:3000/learn) and select **Hello**, or open [the lesson directly](http://127.0.0.1:3000/learn/hello). The page shows **你好**, **nǐ hǎo**, a literal gloss, and a usage tip. The lesson comes from bundled data and does not need an account, a database, or a model key. The first build or dev session may need internet access for dependencies and Google's Geist fonts.

## What runs where

| Area | Entry | Behavior |
| --- | --- | --- |
| Lesson library | [`src/app/learn/`](src/app/learn/) and [`src/content/phrases.json`](src/content/phrases.json) | Static lessons from bundled phrase data. |
| Practice | [`src/app/onboarding/`](src/app/onboarding/), [`src/app/chat/`](src/app/chat/), [`src/app/challenge/`](src/app/challenge/) | Choose a level and practice a scenario or answer a daily prompt. Live chat and AI feedback require server-side OpenAI configuration. |
| Review and progress | [`src/app/mistakes/`](src/app/mistakes/), [`src/app/dashboard/`](src/app/dashboard/), [`src/lib/storage.ts`](src/lib/storage.ts) | The browser stores local progress; Supabase is optional and can store progress for signed-in users. Use a fresh browser profile and synthetic practice text when testing. |

The server-side [model client](src/lib/ai.ts) sends conversation or feedback input to OpenAI when those features are used. Keep `OPENAI_API_KEY` on the server; never put it in browser-visible settings. `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` are public connection parameters, not places for service credentials. Do not use real learner records to test a checkout.

## Verify a change

Run `npm run lint`, `npm test`, and `npm run build` from the repository root after installing dependencies. The test script uses Node's test runner with TypeScript support. A successful build or a lesson preview does not verify live AI feedback or Supabase sign-in. Report security issues as described in [SECURITY.md](SECURITY.md).

## 中文

[English](#chinesethinking)

ChineseThinking 面向已经掌握基础中文、想练习地道表达的学习者。可以先浏览短语课，再用情景对话和每日挑战练习，最后在错题页回顾。

**无账号试用：** 安装 Node.js 24 和 npm，在仓库根目录运行 `npm ci`，再运行 `npm run dev -- --hostname 127.0.0.1`。打开 [短语库](http://127.0.0.1:3000/learn)，选择 **Hello**，确认页面显示「你好」、拼音和使用提示。教材来自仓库，不需要模型密钥或数据库；安装依赖和首次编译字体可能联网。

**数据边界：** AI 对话与模型反馈会由服务器把练习内容发给 OpenAI。模型密钥只放服务端。浏览器会存本地进度；配置 Supabase 后，登录用户的进度也可能写入 Supabase。验证请用虚构内容，不用真实学员记录。

**维护：** 运行 `npm run lint`、`npm test`、`npm run build`。本地短语页通过不代表验证了真实模型或登录。

## License and related projects

[MIT License](LICENSE) · [Chinese Mission](https://github.com/shengdabai/Chinese-Mission) · [LinguaLens](https://github.com/shengdabai/Chinese-Learning-App) · [HSK Prep Platform](https://github.com/shengdabai/hsk-prep-platform)
