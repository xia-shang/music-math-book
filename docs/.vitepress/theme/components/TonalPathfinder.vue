<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from '../i18n'

const { t } = useI18n()

type Key = { position: number; mode: 'M' | 'm' }
type Edge = {
  positionDifference: number
  modePenalty: number
  weight: number
  commonTones: number
}

const MAJOR_NAMES = ['C', 'G', 'D', 'A', 'E', 'B', 'F♯', 'D♭', 'A♭', 'E♭', 'B♭', 'F']
const MINOR_NAMES = ['A', 'E', 'B', 'F♯', 'C♯', 'G♯', 'D♯', 'B♭', 'F', 'C', 'G', 'D']
const MAJOR_STEPS = [0, 2, 4, 5, 7, 9, 11]
const MINOR_STEPS = [0, 2, 3, 5, 7, 8, 10]
const KEYS: Key[] = [
  ...Array.from({ length: 12 }, (_, position) => ({ position, mode: 'M' as const })),
  ...Array.from({ length: 12 }, (_, position) => ({ position, mode: 'm' as const }))
]

const source = ref(0) // C major
const destination = ref(15) // F-sharp minor
const modePenaltyValue = ref(3)

function keyName(index: number): string {
  const key = KEYS[index]
  const name = key.mode === 'M' ? MAJOR_NAMES[key.position] : MINOR_NAMES[key.position]
  return `${name} ${key.mode === 'M' ? t('大调', 'major') : t('小调', 'minor')}`
}

function pitchClasses(index: number): Set<number> {
  const key = KEYS[index]
  const tonic =
    key.mode === 'M'
      ? (7 * key.position) % 12
      : (7 * key.position + 9) % 12
  const steps = key.mode === 'M' ? MAJOR_STEPS : MINOR_STEPS
  return new Set(steps.map((step) => (tonic + step) % 12))
}

function edgeBetween(a: number, b: number): Edge | null {
  if (a === b) return null
  const keyA = KEYS[a]
  const keyB = KEYS[b]
  const rawDifference = Math.abs(keyA.position - keyB.position)
  const positionDifference = Math.min(rawDifference, 12 - rawDifference)
  if (positionDifference > 2) return null

  const changesMode = keyA.mode !== keyB.mode
  const penalty = changesMode ? modePenaltyValue.value : 0
  const weight = positionDifference + penalty
  // Match ch09_topology.py: zero-cost edges are omitted from this graph.
  if (weight <= 0) return null

  const tonesA = pitchClasses(a)
  const commonTones = [...pitchClasses(b)].filter((pitch) => tonesA.has(pitch)).length
  return { positionDifference, modePenalty: penalty, weight, commonTones }
}

const result = computed(() => {
  const size = KEYS.length
  const distances = Array(size).fill(Number.POSITIVE_INFINITY) as number[]
  const previous = Array(size).fill(-1) as number[]
  const visited = Array(size).fill(false) as boolean[]
  distances[source.value] = 0

  // The graph has only 24 nodes, so a simple O(V²) Dijkstra is easy to inspect.
  for (let iteration = 0; iteration < size; iteration++) {
    let current = -1
    for (let node = 0; node < size; node++) {
      if (
        !visited[node] &&
        (current === -1 || distances[node] < distances[current] - 1e-12)
      ) {
        current = node
      }
    }
    if (current === -1 || !Number.isFinite(distances[current])) break
    if (current === destination.value) break
    visited[current] = true

    for (let next = 0; next < size; next++) {
      const edge = edgeBetween(current, next)
      if (!edge || visited[next]) continue
      const candidate = distances[current] + edge.weight
      if (candidate < distances[next] - 1e-12) {
        distances[next] = candidate
        previous[next] = current
      }
    }
  }

  if (!Number.isFinite(distances[destination.value])) return null

  const nodes: number[] = []
  for (let node = destination.value; node !== -1; node = previous[node]) {
    nodes.push(node)
    if (node === source.value) break
  }
  if (nodes[nodes.length - 1] !== source.value) return null
  nodes.reverse()

  const edges = nodes.slice(1).map((node, index) => edgeBetween(nodes[index], node)!)
  return {
    nodes,
    edges,
    total: distances[destination.value],
    direct: edgeBetween(source.value, destination.value)
  }
})
</script>

<template>
  <div class="tonal-pathfinder">
    <div class="tonal-pathfinder__controls">
      <label>
        <span>{{ t('起点', 'From') }}</span>
        <select v-model.number="source">
        <option v-for="(key, index) in KEYS" :key="`from-${key.mode}-${key.position}`" :value="index">
            {{ keyName(index) }}
          </option>
        </select>
      </label>

      <label>
        <span>{{ t('目标调', 'Destination') }}</span>
        <select v-model.number="destination">
        <option v-for="(key, index) in KEYS" :key="`to-${key.mode}-${key.position}`" :value="index">
            {{ keyName(index) }}
          </option>
        </select>
      </label>

      <label>
        <span>
          {{ t('跨大小调罚分', 'Mode-change penalty') }}
          <b>λ = {{ modePenaltyValue }}</b>
        </span>
        <input v-model.number="modePenaltyValue" type="range" min="1" max="6" step="1" />
      </label>
    </div>

    <div v-if="result" class="tonal-pathfinder__result" aria-live="polite">
      <div class="tonal-pathfinder__summary">
        <strong>{{ t('模型内最短路径', 'Shortest path in this model') }}</strong>
        <span>
          {{ t('总代价', 'Total cost') }}: <b>{{ result.total.toFixed(1) }}</b>
        </span>
        <span>
          {{ t('转调次数', 'Modulations') }}: <b>{{ result.edges.length }}</b>
        </span>
        <span>
          {{ t('直接转调', 'Direct edge') }}:
          <b>{{
            source === destination
              ? t('起点即为目标', 'Already at destination')
              : result.direct
                ? result.direct.weight.toFixed(1)
                : t('不可一步到达', 'Not reachable in one step')
          }}</b>
        </span>
      </div>

      <div
        class="tonal-pathfinder__route"
        role="list"
        :aria-label="t('最短转调路径', 'Shortest modulation path')"
      >
        <template v-for="(node, index) in result.nodes" :key="node">
          <span class="tonal-pathfinder__key" role="listitem">{{ keyName(node) }}</span>
          <span v-if="index < result.edges.length" class="tonal-pathfinder__edge">
            <span aria-hidden="true">→</span>
            <small>
              Δn {{ result.edges[index].positionDifference }} +
              {{ result.edges[index].modePenalty }} = {{ result.edges[index].weight }}
              · {{ t('共同音', 'common tones') }} {{ result.edges[index].commonTones }}
            </small>
          </span>
        </template>
      </div>
    </div>

    <p v-else class="tonal-pathfinder__empty" aria-live="polite">
      {{ t('这组参数下没有可达路径。', 'No route is reachable with these settings.') }}
    </p>

    <p class="tonal-pathfinder__note">
      {{ t(
        '图的连边规则与正文相同（调号位置差不超过 2）；滑块只改变跨模式罚分。最短路只对这套代价函数成立，不等于音乐上的唯一或最佳转调。',
        'The graph uses the chapter’s rules (key-position distance at most 2); the slider changes only the mode-switch penalty. A shortest path is optimal for this cost function, not a uniquely or musically best modulation.'
      ) }}
    </p>
  </div>
</template>

<style scoped>
.tonal-pathfinder {
  margin: 1.5rem 0;
  padding: 1rem;
  border: 1px solid var(--vp-c-divider);
  border-radius: 12px;
  background: var(--vp-c-bg-soft);
}

.tonal-pathfinder__controls {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(170px, 1fr));
  gap: 1rem;
}

.tonal-pathfinder__controls label {
  display: grid;
  gap: 0.45rem;
  font-size: 0.9rem;
}

.tonal-pathfinder__controls select {
  width: 100%;
  min-width: 0;
  padding: 0.45rem 0.6rem;
  border: 1px solid var(--vp-c-divider);
  border-radius: 6px;
  color: var(--vp-c-text-1);
  background: var(--vp-c-bg);
}

.tonal-pathfinder__controls input[type='range'] {
  width: 100%;
  accent-color: var(--vp-c-brand-1);
}

.tonal-pathfinder__result {
  margin-top: 1.1rem;
}

.tonal-pathfinder__summary {
  display: flex;
  flex-wrap: wrap;
  gap: 0.45rem 1rem;
  align-items: baseline;
  font-size: 0.9rem;
}

.tonal-pathfinder__route {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
  align-items: center;
  margin-top: 0.85rem;
}

.tonal-pathfinder__key {
  padding: 0.3rem 0.55rem;
  border: 1px solid var(--vp-c-divider);
  border-radius: 6px;
  background: var(--vp-c-bg);
  font-weight: 650;
  white-space: nowrap;
}

.tonal-pathfinder__edge {
  display: inline-flex;
  gap: 0.3rem;
  align-items: center;
  color: var(--vp-c-text-2);
}

.tonal-pathfinder__edge small {
  font-size: 0.75rem;
  white-space: nowrap;
}

.tonal-pathfinder__note,
.tonal-pathfinder__empty {
  margin: 0.85rem 0 0;
  color: var(--vp-c-text-2);
  font-size: 0.85rem;
}
</style>
