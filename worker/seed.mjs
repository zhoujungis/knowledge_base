// 种子数据（Cloudflare Pages 版）：admin / demo 用户、演示知识库与文档、内置模型
// 通过 bootstrap token 初始化；文件写入 R2，任务由 waitUntil 执行。
import { uid, now, hashPassword } from './util.mjs';
import { enqueueDoc } from './routes/docs.mjs';

const SANGUO_MD = `# 三国时代全史

> 本文档为書閣演示语料，涵盖东汉末年至西晋统一的主要历史脉络。

## 第一章 乱世开启

### 1.1 东汉末年

东汉末年政治腐败，外戚与宦官交替专权，朝政日坏。桓帝、灵帝时期卖官鬻爵成风，地方豪强兼并土地，百姓负担沉重。天灾频仍加上苛政，社会矛盾迅速激化，为大规模民变埋下伏笔。

中平元年（184年），张角领导的黄巾起义爆发。起义军头裹黄巾，以"苍天已死，黄天当立"为口号，席卷八州。虽然起义主力在数月内被镇压，但东汉为平乱不得不放权于州郡长官和地方豪强，中央权威自此瓦解，军阀割据时代拉开序幕。

### 1.2 董卓之乱

中平六年（189年），汉灵帝驾崩，外戚何进召凉州军阀董卓入京诛杀宦官。董卓趁机控制朝廷，废少帝刘辩，立献帝刘协，独揽大权。他纵兵劫掠洛阳，后迁都长安，焚毁洛阳宫室，造成空前破坏。

初平元年（190年），关东诸侯组成联军讨伐董卓，盟主为袁绍。联军各路心怀异志互相观望，只有曹操、孙坚等少数人真正与董卓军交战。董卓死后，其部将李傕、郭汜作乱关中，献帝流离失所，直至建安元年（196年）被曹操迎至许昌，史称"挟天子以令诸侯"的开端。

## 第二章 群雄逐鹿

### 2.1 曹操的崛起

曹操字孟德，沛国谯人，出身宦官养子家庭。他早年起兵讨董，随后在兖州击败青州黄巾军，收编三十万降卒组成"青州兵"，奠定军事基础。他推行屯田制，将流民组织起来开垦荒地，使军粮供应稳定，这在连年饥荒的乱世中是巨大的竞争优势。

在人才方面，曹操多次颁布"求贤令"，打破门第观念唯才是举，吸引了荀彧、荀攸、郭嘉、贾诩、程昱等一流谋士。政治上，他于建安元年迎汉献帝至许昌，取得了号令天下的政治名分。

### 2.2 官渡之战

建安五年（200年），曹操与袁绍在官渡展开战略决战，这是中国历史上著名的以少胜多战役。当时袁绍拥兵约十万、战马万匹，曹操兵力不足其一半且粮草将尽。

曹操在官渡之战中采取了以下关键策略：第一，正面相持消耗，以坚固营垒抵御袁绍大军，同时派徐晃、史涣截击袁军粮道；第二，声东击西解白马之围，关羽于万军中斩颜良；第三，在许攸来降后采纳其建议，亲率五千步骑夜袭乌巢，焚烧袁绍万余车军粮并尽斩淳于琼等护粮将领；第四，乘袁军军心崩溃发动总攻，坑杀降卒七万余人。官渡之战奠定了曹操统一北方的基础。

战后曹操缴获了大量己方人员私通袁绍的书信，他下令全部烧毁不予追究，以此安定人心，展现了高超的政治智慧。

### 2.3 赤壁之战

建安十三年（208年），曹操南下荆州，刘琮不战而降。曹操号称拥兵八十万（实际约二十余万，其中七八万为荆州降卒）顺江东下，意图一举消灭孙权与刘备。

孙刘联军约五万人，由周瑜、程普统领，刘备军配合作战。联军利用曹军不习水战、疫病流行的弱点，黄盖献火攻之计，诈降接近曹军水寨后纵火，火烧连营。曹操战船被焚，大军溃败，退守北方。赤壁之战确立了三国鼎立的雏形，是中国历史上又一场以少胜多的决定性战役。

## 第三章 三分天下

### 3.1 刘备入蜀

刘备字玄德，涿郡人，早年颠沛流离，先后依附公孙瓒、陶谦、曹操、袁绍、刘表。三顾茅庐请出诸葛亮后，确立"隆中对"战略：跨有荆益，联吴抗曹。赤壁之战后刘备占据荆州南部四郡，随后应刘璋之邀入蜀，于建安十九年（214年）夺取益州。

建安二十四年（219年），刘备在汉中击败曹操称汉中王，势力达到顶峰。同年关羽北伐襄樊，水淹七军威震华夏，但随后吕蒙白衣渡江袭取荆州，关羽败走麦城被杀，蜀汉失去荆州，隆中对的战略构想宣告破产。

### 3.2 孙权经营江东

孙权字仲谋，十八岁继承兄长孙策基业。他善于用人，先后依靠周瑜、鲁肃、吕蒙、陆逊等名将，对张昭等文臣也推心置腹。在经济上，孙权派遣卫温、诸葛直到达夷洲（今台湾），开发山越地区，推动江南经济发展。

229年孙权称帝，国号吴，定都建业（今南京）。吴国凭借长江天险和强大水军，始终保持着对北方政权的防御优势。

### 3.3 诸葛治蜀与夷陵之战

刘备称帝后为夺回荆州并为关羽报仇，于章武元年（221年）亲率大军伐吴。东吴任命年轻的陆逊为大都督，陆逊采取战略退却，坚守不出，待蜀军疲惫、连营七百里时，于夷陵一带火攻反击，蜀军大败，几乎全军覆没。刘备退至白帝城，次年托孤诸葛亮后病逝。

诸葛亮治蜀期间，法治严明而公平，发展蜀锦贸易，南征平定孟获，五次北伐中原。建兴十二年（234年），诸葛亮病逝于五丈原，"出师未捷身先死"成为千古遗憾。

## 第四章 时代落幕

### 4.1 三国的衰落

蜀汉后期，刘禅宠信宦官黄皓，朝政懈怠。曹魏方面，司马懿通过高平陵之变掌握大权，司马师、司马昭兄弟相继专政，弑杀魏帝曹髦。东吴后期孙皓暴虐，民心尽失。三国均陷入内部腐化与权力斗争。

### 4.2 三国归晋

263年，魏将钟会、邓艾伐蜀，邓艾偷渡阴平直取成都，刘禅投降，蜀汉灭亡。265年，司马炎代魏称帝建立西晋。279年，晋军六路伐吴，次年孙皓投降，三国时代正式结束，中国重归统一。

从184年黄巾起义到280年三国归晋，近百年间英雄辈出、谋略纵横。这段历史因为陈寿《三国志》的正史记载与罗贯中《三国演义》的文学演绎，成为中华文化中最具生命力的题材之一。

> 参考语料：《三国志》《后汉书》《资治通鉴》相关纪传（节选改写，供检索演示）。`;

const CODE_MD = `# 前端工程化实践

## 第一章 工程化概览

### 1.1 为什么需要工程化

前端工程化的本质是用系统化手段解决规模协作问题：统一构建、统一规范、统一质量门禁。当项目超过 5 人、代码超过 5 万行时，没有工程化约束，熵增会让项目迅速腐化。

### 1.2 构建工具选型

Vite 基于原生 ESM 启动极快，适合中大型 SPA；Webpack 生态最成熟，复杂场景可控性高；Rspack/Turbopack 用 Rust/Go 重写，兼顾速度与生态。选型原则：优先团队熟悉度，其次构建性能，最后插件生态。

## 第二章 代码质量

### 2.1 Lint 与格式化

ESLint 负责逻辑错误与风格检查，Prettier 负责格式化，二者分工明确。推荐 ESLint flat config + eslint-config-prettier 避免规则冲突。提交阶段用 lint-staged 只检查暂存文件，配合 husky 的 pre-commit 钩子，将问题拦截在提交前。

### 2.2 TypeScript 渐进策略

新项目直接开启 strict；存量项目分三步：先 allowJs 混编，再对核心模块开启 noImplicitAny，最后全局严格化。类型体操克制使用，业务代码的目标是可读的类型而不是炫技的类型。

## 第三章 性能优化

### 3.1 首屏优化三板斧

代码分割按路由粒度 import()；关键依赖预加载 preload；图片全部走现代格式（AVIF/WebP）+ srcset 响应式。目标是 LCP < 2.5s、CLS < 0.1。

### 3.2 运行时性能

长任务用 requestIdleCallback 或时间切片拆分；列表虚拟化处理万级数据；React 项目用 memo/useMemo 前先用 Profiler 证明存在浪费，不要盲目优化。

## 第四章 CI/CD

### 4.1 流水线设计

一条合格的前端流水线应包含：安装依赖（锁定 lockfile）→ Lint/类型检查 → 单元测试 → 构建 → 产物分析（bundle-size diff）→ 部署预发 → 冒烟测试 → 生产发布。每一步失败即阻断，杜绝带病上线。

### 4.2 灰度与回滚

生产发布走灰度：5% → 20% → 100%，每档观察错误率与核心指标。静态资源带内容 hash，HTML 关闭缓存，保证回滚只需切换 HTML 指向。配合 feature flag 控制功能级开关，实现部署与发布的解耦。`;

const GAME_MD = `# 独立游戏设计札记

## 第一章 核心循环

### 1.1 什么是核心循环

核心循环（Core Loop）是玩家在游戏中反复执行的行为闭环：行动 → 反馈 → 奖励 → 更强的行动欲望。例如"战斗 → 掉落装备 → 变强 → 挑战更难敌人"。独立游戏的成败往往取决于核心循环在头十分钟是否成立。

### 1.2 反馈设计

输入反馈必须在 100ms 内可感知：按键音效、打击停顿（hitstop）、镜头微震、粒子飞溅。《蔚蓝》（Celeste）的跳跃手感之所以顶级，是因为土狼时间（coyote time）和跳跃缓冲（jump buffer）两个细节让操作宽容而不失精准。

## 第二章 内容规划

### 2.1 小团队的内容取舍

独立团队最大的陷阱是内容膨胀。原则：把预算的 60% 投入到核心循环的打磨，30% 做关卡，10% 做叙事包装。一个打磨到位的 2 小时流程，远胜十个粗糙的系统堆砌。

### 2.2 引擎选型

Unity 适合 2D/3D 通吃、生态成熟；Godot 开源免费、轻量、GDScript 上手快；自研引擎仅推荐有引擎经验且玩法强依赖底层定制的团队。选型时重点评估目标平台的导出质量与商店合规成本。

## 第三章 发行与生存

### 3.1 愿望单经济学

Steam 愿望单是发行生命线。经验数据：上线首周销量约为愿望单数的 10%~20%，愿望单破万再发行是及格线。Demo 试玩节（Next Fest）是获取愿望单的最佳窗口期，务必准备 15 分钟能展示核心乐趣的 Demo。

### 3.2 本地化优先级

中文市场对独立游戏越来越重要，简体中文本地化的性价比通常仅次于英文。注意：机翻直接上架会招致差评，至少要做人工校对的关键文本（UI、教程、剧情开头）。`;

export async function initDemo(env, db, executionContext = null) {
  if (await db.one('SELECT id FROM users LIMIT 1')) return { ok: false, message: '已存在用户，跳过初始化（如需重置请先清空 D1）' };

  const production = env?.ENV === 'production';
  const adminPassword = env?.BOOTSTRAP_ADMIN_PASSWORD || (production ? '' : 'admin12345');
  const demoPassword = env?.BOOTSTRAP_DEMO_PASSWORD || (production ? '' : 'demo12345');
  if (!adminPassword || !demoPassword) throw new Error('生产初始化必须配置 BOOTSTRAP_ADMIN_PASSWORD 和 BOOTSTRAP_DEMO_PASSWORD');

  const t = now();
  // ---------- 用户 ----------
  const adminId = uid('u_'), demoId = uid('u_');
  await db.insert('users', { id: adminId, email: 'admin@shuge.dev', password_hash: await hashPassword(adminPassword), role: 'admin', status: 'active', email_verified: 1, created_at: t, last_login_at: t });
  await db.insert('user_profiles', { user_id: adminId, name: '管理员', avatar: '', title: '系统管理员', bio: '書閣平台管理员账号', company: 'ShuGe', updated_at: t });
  await db.insert('users', { id: demoId, email: 'demo@shuge.dev', password_hash: await hashPassword(demoPassword), role: 'user', status: 'active', email_verified: 1, created_at: t, last_login_at: t });
  await db.insert('user_profiles', { user_id: demoId, name: '演示用户', avatar: '', title: '知识管理爱好者', bio: '这是一个演示账号，预置了三国、编程、游戏开发三个知识库。', company: '', updated_at: t });

  // ---------- 外部模型示例与本地回退 ----------
  await db.insert('ai_models', { id: uid('mdl'), name: '本地回退（无需配置）', provider: 'demo', kind: 'chat', model_name: 'local-extractive', base_url: '', api_key_enc: '', temperature: 0.7, max_tokens: 2048, top_k: 5, chunk_size: 400, chunk_overlap: 60, input_price: 0, output_price: 0, is_active: 1, is_default: 1, created_at: t });
  await db.insert('ai_models', { id: uid('mdl'), name: '本地哈希嵌入', provider: 'demo', kind: 'embedding', model_name: 'local-hash-1024', base_url: '', api_key_enc: '', temperature: 0, max_tokens: 0, top_k: 5, chunk_size: 400, chunk_overlap: 60, input_price: 0, output_price: 0, is_active: 1, is_default: 1, created_at: t });
  await db.insert('ai_models', { id: uid('mdl'), name: 'GPT-5.x（示例，未配置）', provider: 'openai', kind: 'chat', model_name: 'gpt-4o-mini', base_url: 'https://api.openai.com/v1', api_key_enc: '', temperature: 0.7, max_tokens: 2048, top_k: 6, chunk_size: 500, chunk_overlap: 80, input_price: 0.15, output_price: 0.6, is_active: 0, is_default: 0, created_at: t });

  // ---------- 知识库 ----------
  const kbSanguo = uid('kb'), kbCode = uid('kb'), kbGame = uid('kb'), kbPrivate = uid('kb');
  const kbs = [
    { id: kbSanguo, name: '三国研究', description: '东汉末年到西晋统一的历史资料库：人物、战役、制度与《三国志》《三国演义》研究笔记。', icon: '⚔️', color: '#b5342b', tags: ['历史', '三国志', '研究'] },
    { id: kbCode, name: '编程笔记', description: '前端工程化、后端架构与工具链的学习笔记。', icon: '🧑‍💻', color: '#2b6cb0', tags: ['编程', '工程化'] },
    { id: kbGame, name: '游戏开发', description: '游戏设计、引擎选型与独立游戏开发经验。', icon: '🎮', color: '#7c3aed', tags: ['游戏', 'Unity'] },
    { id: kbPrivate, name: '私人资料', description: '个人文档，仅自己可见。', icon: '🔒', color: '#4a5568', tags: [] },
  ];
  for (const kb of kbs) {
    await db.insert('knowledge_bases', { id: kb.id, owner_id: demoId, name: kb.name, description: kb.description, icon: kb.icon, color: kb.color, visibility: 'private', qa_count: 0, created_at: t, updated_at: t });
    await db.insert('knowledge_members', { kb_id: kb.id, user_id: demoId, role: 'owner', joined_at: t });
    for (const tagName of kb.tags) {
      let tag = await db.one('SELECT id FROM tags WHERE name=?', tagName);
      if (!tag) { await db.insert('tags', { id: uid('tag'), name: tagName }); tag = await db.one('SELECT id FROM tags WHERE name=?', tagName); }
      await db.insert('knowledge_tags', { kb_id: kb.id, tag_id: tag.id });
    }
  }

  // ---------- 文档（写入 R2 + waitUntil 异步处理） ----------
  const wudi = `三国志·魏书·武帝纪（节选）\n\n太祖武皇帝，沛国谯人也，姓曹，讳操，字孟德，汉相国参之后。\n\n建安元年，太祖迎天子都许。五年，公与袁绍相拒于官渡。绍遣淳于琼等将兵万余人北迎运车，公用荀攸计，遣徐晃、史涣邀击，走之。公与绍相拒连月，虽比战斩将，然众少粮尽，士卒疲乏。公谓运者曰："却十五日，为汝破绍，不复劳汝矣。"冬十月，绍遣车运谷，使淳于琼等五人将兵万余人送之，宿绍营北四十里。绍谋臣许攸贪财，绍不能足，来奔，因说公击琼等。公乃留曹洪守壁，自将步骑五千人夜往击之，尽斩琼等，绍军大溃，尽坑之。公收绍宝物，得图书金帛，尽以赐将士。\n\n十二年，公东征刘备，破之，生禽其将夏侯博。十四年，公军谯，作轻舟，治水军。十六年，西征马超、韩遂，用贾诩离间之计，大破之于渭南。\n\n建安二十五年正月，太祖崩于洛阳，年六十六。`;
  const docs = [
    { kb: kbSanguo, user: demoId, name: '三国时代全史.md', type: 'md', content: SANGUO_MD },
    { kb: kbSanguo, user: demoId, name: '三国志·武帝纪（节选）.txt', type: 'txt', content: wudi },
    { kb: kbCode, user: demoId, name: '前端工程化实践.md', type: 'md', content: CODE_MD },
    { kb: kbGame, user: demoId, name: '独立游戏设计札记.md', type: 'md', content: GAME_MD },
  ];
  for (const d of docs) {
    const id = uid('doc');
    const storageKey = `${d.kb}/${id}.${d.type}`;
    await env.BUCKET.put(storageKey, new TextEncoder().encode(d.content), { httpMetadata: { contentType: d.type === 'md' ? 'text/markdown' : 'text/plain' } });
    await db.insert('documents', {
      id, kb_id: d.kb, user_id: d.user, name: d.name, type: d.type, source: 'file', source_url: '',
      storage_key: storageKey, size_bytes: new TextEncoder().encode(d.content).length, mime: 'text/markdown',
      status: 'queued', error: '', meta: '{}', created_at: t, updated_at: t,
    });
    await db.insert('document_versions', { id: uid('dv'), document_id: id, version: 1, storage_key: storageKey, note: '初始上传', user_id: d.user, created_at: t });
    await enqueueDoc(env, db, id, false, executionContext);
  }
  return { ok: true, message: production ? '演示数据初始化完成。管理员密码使用部署时配置的 Secret；文档已进入处理队列。' : '演示数据初始化完成：admin@shuge.dev / admin12345，demo@shuge.dev / demo12345。文档已进入处理队列。' };
}
