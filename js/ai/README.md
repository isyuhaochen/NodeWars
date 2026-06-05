# AI

当前 AI 由 `director.js` 调度,策略文件放在 `strategies/` 目录。每个 AI 阵营可以在设置页单独选择策略。

- `strategic.js`:默认策略,会估算在途兵力、前线压力、目标价值,并尝试集火同一目标。
- `greedy.js`:保留的对照策略,逐城选择最低分目标。

公共态势计算放在 `common.js`。

## 战略算法

每次 AI 计时器触发时,对每个 AI 阵营执行:

1. 统计己方城池、敌对城池、在途援军、在途敌军。同队阵营不视为敌对目标。
2. 先找是否有城池处于压力状态;如果有,从附近高兵力城池派兵回防。
3. 维护一个阵营级 `focusTargetId`,尽量让多座城池集火同一目标。
4. 给可攻击目标打分:道路距离、有效守军、城池等级、道路连通度、己方相邻城池、已承诺在途兵力。
5. 每次最多下 `CONFIG.aiMaxOrdersPerTick` 个命令,避免 AI 一次性爆量出兵造成卡顿和战局雪崩。

目标评分大致倾向:

```text
score = roadDistance
      + effectiveDefense * 7.6
      - castleValue
      - adjacentFriendlyCount * 34
      - focusBonus
      + overcommitPenalty
```

## 贪心算法

逐城选择最低分目标:

```text
score = roadDistance + effectiveDefense * 8
```

并带有几个修正:

- 兵力不足以攻下目标: `+600`
- 目标是中立城: `-130`
- 目标是玩家控制阵营: `+55`

难度参数来自 `CONFIG.difficulty`,主要影响:

- 出兵阈值 `threshold`
- 决策间隔 `minInterval/maxInterval`
- 出兵比例 `ratio`
- 非必胜进攻概率 `aggression`

## 局限

- 不识别关键通道/桥头堡。
- 不预测路上部队相遇后的未来损耗。
- 不做长期经济规划。

## 后续可扩展

- `frontline.js`: 基于边境线推进。
- `chokepoint.js`: 识别桥梁与瓶颈道路。
- `economy.js`: 按长期产兵收益决定扩张优先级。
