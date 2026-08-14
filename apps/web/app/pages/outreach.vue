<script setup lang="ts">
import { campaigns } from '~/utils/mock-data';

const statusLabel: Record<string, string> = { draft: 'Draft', active: 'Active', paused: 'Paused' };
</script>

<template>
  <div class="page">
    <div class="page-header">
      <div>
        <h1>Outreach</h1>
        <p class="text-muted">
          Sequences and sending — last in the build order (ARCHITECTURE §11) and behind a
          <span class="mono">MailTransport</span> interface so a dedicated ESP is a config change, not a
          rewrite. Any reply halts the remaining sequence for that prospect (§7).
        </p>
      </div>
      <button class="btn btn-primary">New campaign</button>
    </div>

    <div class="card">
      <div class="table-scroll">
        <table class="data-table">
          <thead>
            <tr>
              <th>Campaign</th>
              <th>Target</th>
              <th>Contacted</th>
              <th>Replied</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="c in campaigns" :key="c.id">
              <td class="link-strong">{{ c.name }}</td>
              <td class="mono">{{ c.target }}</td>
              <td class="mono">{{ c.contacted }}</td>
              <td class="mono">{{ c.replied }}</td>
              <td><span class="badge" :class="c.status === 'active' ? 'badge-good' : 'badge-neutral'">{{ statusLabel[c.status] }}</span></td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <div class="card card-pad notice">
      <strong>Not wired up yet.</strong> Sending, IMAP reply detection, and suppression-list enforcement
      land in build phase 6, after scoring and prospecting ship (see root <code>CLAUDE.md</code>).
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
  max-width: 640px;
}
.link-strong {
  font-weight: 600;
}
.notice {
  font-size: 13px;
  color: var(--text-muted);
  background: var(--surface-muted);
}
code {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 4px;
  padding: 1px 5px;
  font-size: 12.5px;
}
</style>
