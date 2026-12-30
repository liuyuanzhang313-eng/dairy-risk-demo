# V1.1 Public Staging 数据白名单（2026-12-28）

状态：`LOCAL_ONLY_NOT_FOR_RELEASE`。本清单仅用于本地静态 staging 技术验收，不代表公开展示已获数据所有者批准。

## 允许进入 staging 的汇总字段

- 研究总览：牧场数、牛数、天数、牛·日总数、总体拆分计数、任务名称、冻结版本/模型/Policy/Evidence 标识；
- 数据管理：六病风险集阳性数、乳变量/Days_Dry/动态变量/BCS 缺失比例与第一胎缺失数；
- 疾病风险预测：六病内部测试与留出评价集的 AUC、95% CI、AP、Brier、n/阳性数、报告规则与不可报告说明；macro-AUC；
- 模型解释：Group SHAP Top 3、IG Top 3、证据等级/解释上限、证据缺口；
- PE-LLM：B0–B4 臂级 n、native pass、final pass、fallback、abstain、mean missing disclosures；六病主分析 Policy 组件效应及置信区间/Holm P；B4 42/42 与 37/42 fallback；RAG 无稳定获益的冻结结论；
- 审计与报告：冻结版本、模型、Policy、Evidence package、生成时间、状态说明、静态 FAQ；
- 来源文件仅用于生成汇总，不展示内部目录路径；具体文件哈希记录在内部归档中。

## 明确排除

- `M0_web_cache.json` 完整内容、`cases` / `llm_cases` 数组；
- 任何 `IT-###` / `H4-###` 病例 ID、Cow_ID、牧场标识、真实结局或诊断日期；
- 42 个 PE-LLM 病例的 B3/B4 原始输出、Evidence Core、RAG 原文、逐病例审计；
- 模型权重、`final_predictions.npz`、split、selection、构建脚本、内部模板；
- 本地会话审计、服务器日志、人工复核记录；
- 任何包含病例级信息或内部路径的截图。

## 小样本/间接识别审查

- 当前 staging 仅展示研究级汇总表；所有疾病/评价集阳性数均按论文报告口径展示；
- 不提供牧场级交叉表、病例级列表或可组合定位个体的细粒度字段；
- 正式公开展示前，仍需数据所有者与隐私审查确定小样本抑制阈值和交叉表规则；本 staging 不自行认定其已满足公开条件。
