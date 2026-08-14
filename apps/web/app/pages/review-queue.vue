<script setup lang="ts">
import { computed, reactive, ref } from 'vue';

type Severity = 'info' | 'low' | 'medium' | 'high' | 'critical';
type Decision = 'pending' | 'confirmed_toxic' | 'false_positive';

const { data: reviewQueue } = await useFetch('/api/v1/review-queue', { default: () => [] });

const decisions = reactive<Record<number, Decision>>({});
const severityFilter = ref<Severity | 'all'>('all');

const visible = computed(() =>
  reviewQueue.value.filter((f) => severityFilter.value === 'all' || f.severity === severityFilter.value),
);

function decide(id: number, decision: Decision) {
  decisions[id] = decision;
}

function decisionOf(id: number): Decision {
  return decisions[id] ?? 'pending';
}

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}
</script>

<template>
  <div class="page">
    <div class="page-header">
      <div>
        <h1>Review queue</h1>
        <p class="text-muted">
          Nothing auto-disavows. Confirm a flag as toxic or mark it a false positive — decisions feed
          back into weight tuning (ARCHITECTURE §5).
        </p>
      </div>
      <select v-model="severityFilter" class="severity-filter">
        <option value="all">All severities</option>
        <option value="critical">Critical</option>
        <option value="high">High</option>
        <option value="medium">Medium</option>
        <option value="low">Low</option>
        <option value="info">Info</option>
      </select>
    </div>

    <div class="card">
      <div class="table-scroll">
        <table class="data-table">
          <thead>
            <tr>
              <th>Domain</th>
              <th>Project</th>
              <th>Rule</th>
              <th>Severity</th>
              <th>Reason</th>
              <th>Scores</th>
              <th>Flagged</th>
              <th>Decision</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="f in visible" :key="f.id">
              <td class="link-strong">{{ f.domain }}</td>
              <td class="text-muted">{{ f.projectLabel }}</td>
              <td class="mono">{{ f.ruleCode }}</td>
              <td><SeverityBadge :severity="f.severity" /></td>
              <td class="text-muted reason-cell">{{ f.reason }}</td>
              <td class="mono">Q {{ f.qualityScore.toFixed(1) }} · T {{ f.toxicityScore.toFixed(0) }}</td>
              <td class="text-faint">{{ formatDate(f.flaggedAt) }}</td>
              <td>
                <div v-if="decisionOf(f.id) === 'pending'" class="decision-actions">
                  <button class="btn btn-sm btn-secondary" @click="decide(f.id, 'confirmed_toxic')">Confirm toxic</button>
                  <button class="btn btn-sm btn-ghost" @click="decide(f.id, 'false_positive')">False positive</button>
                </div>
                <span v-else-if="decisionOf(f.id) === 'confirmed_toxic'" class="badge badge-toxic">Confirmed toxic</span>
                <span v-else class="badge badge-good">False positive</span>
              </td>
            </tr>
            <tr v-if="visible.length === 0">
              <td colspan="8" class="text-faint">No flags match this filter.</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  </div>
</template>

<style scoped>
.page {
  display: flex;
  flex-direction: column;
  gap: 20px;
}
.page-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 20px;
}
.page-header h1 {
  font-size: 22px;
  font-weight: 700;
}
.page-header p {
  margin-top: 4px;
  font-size: 13.5px;
  max-width: 620px;
}
.severity-filter {
  padding: 8px 12px;
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  background: var(--surface);
  font-size: 13px;
  font-weight: 600;
  flex-shrink: 0;
}
.link-strong {
  font-weight: 600;
}
.reason-cell {
  max-width: 280px;
}
.decision-actions {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 5px;
}
</style>
