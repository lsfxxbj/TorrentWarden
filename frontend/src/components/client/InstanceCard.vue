<template>
  <div
    class="instance-card"
    :class="{ active: active, disabled: !instance.enabled, deleting: deleting }"
    @click="handleSelect"
    @dblclick="handleEdit"
    @contextmenu.prevent="handleContextMenu"
  >
    <div class="card-header">
      <!-- 客户端图标 -->
      <img
        v-if="instance.type === 'transmission'"
        src="../../assets/icons/transmission.svg"
        alt="Transmission"
        class="client-icon"
      />
      <img
        v-else
        src="../../assets/icons/qbittorrent.svg"
        alt="qBittorrent"
        class="client-icon"
      />

      <!-- 状态圆点 -->
      <span
        class="status-dot"
        :class="statusColor"
        :title="statusText"
      ></span>

      <!-- 实例名称 -->
      <span class="instance-name" :title="instance.name">{{ instance.name }}</span>

      <!-- 启用/禁用开关 -->
      <el-switch
        :model-value="instance.enabled"
        size="small"
        :disabled="deleting"
        @click.stop
        @change="handleToggleEnabled"
      />

      <!-- 设置按钮（点击编辑） -->
      <el-icon
        class="action-icon"
        title="编辑实例"
        :class="{ 'is-disabled': deleting }"
        @click.stop="handleEdit"
      >
        <Setting />
      </el-icon>

      <!-- 默认星标（点击设为默认） -->
      <el-icon
        class="star"
        :class="{ active: instance.id === instancesStore.defaultView, 'is-disabled': deleting }"
        title="设为默认视图"
        @click.stop="handleSetDefault"
      >
        <StarFilled />
      </el-icon>
    </div>

    <div v-if="cardMode === 'normal'" class="instance-sub">
      {{ instance.host }}:{{ instance.port }}
    </div>
    <template v-if="cardMode === 'detail'">
      <div class="instance-sub">
        {{ instance.type === 'transmission' ? 'Transmission' : 'qBittorrent' }}
        <span v-if="instance.clientVersion"> {{ instance.clientVersion }}</span>
      </div>
      <div class="instance-sub">
        {{ instance.useSSL ? 'https' : 'http' }}://{{ instance.host }}:{{ instance.port }}{{ instance.urlBase || '' }}
      </div>
    </template>

    <!-- 删除中的 loading 遮罩 -->
    <div v-if="deleting" class="deleting-mask">
      <el-icon class="is-loading"><Loading /></el-icon>
    </div>
  </div>
</template>

<script setup>
import { computed, ref } from 'vue';
import { StarFilled, Setting, Loading } from '@element-plus/icons-vue';
import { ElMessageBox, ElMessage } from 'element-plus';
import { useInstancesStore } from '../../stores/instances';
import { useTorrentsStore } from '../../stores/torrents';

const props = defineProps({
  instance: { type: Object, required: true },
  cardMode: { type: String, default: 'normal' },
  active: { type: Boolean, default: false },
});

const emit = defineEmits(['select', 'edit', 'set-default']);
const instancesStore = useInstancesStore();
const torrentsStore = useTorrentsStore();
const deleting = ref(false);

const statusColor = computed(() => {
  if (!props.instance.enabled) return 'gray';
  const version = props.instance.clientVersion;
  if (version) return 'green';
  if (version === null) return 'red';
  return 'gray';
});

const statusText = computed(() => {
  if (!props.instance.enabled) return '已禁用';
  switch (statusColor.value) {
    case 'green': return '在线';
    case 'red': return '离线';
    default: return '未知';
  }
});

function handleSelect() {
  if (deleting.value) return;
  emit('select', props.instance.id);
}

function handleEdit() {
  if (deleting.value) return;
  emit('edit', props.instance);
}

async function handleToggleEnabled(newValue) {
  if (deleting.value) return;
  try {
    const payload = {
      name: props.instance.name,
      type: props.instance.type,
      host: props.instance.host,
      port: props.instance.port,
      username: props.instance.username,
      password: '',
      useSSL: props.instance.useSSL,
      urlBase: props.instance.urlBase,
      enabled: newValue,
    };
    await instancesStore.updateInstance(props.instance.id, payload);
    if (instancesStore.currentId === '__all__' || instancesStore.currentId === props.instance.id) {
      await torrentsStore.fetchTorrents(instancesStore.currentId, true, true);
    }
  } catch (e) {
    // 错误提示已由拦截器处理
  }
}

async function handleSetDefault() {
  if (deleting.value) return;
  if (props.instance.id !== instancesStore.defaultView) {
    await instancesStore.setDefaultView(props.instance.id);
  }
}

async function handleContextMenu() {
  if (deleting.value) return;
  try {
    await ElMessageBox.confirm(
      `确定删除实例「${props.instance.name}」吗？`,
      '删除实例',
      {
        type: 'warning',
        confirmButtonText: '确定删除',
        cancelButtonText: '取消',
      }
    );
    deleting.value = true;
    await instancesStore.deleteInstance(props.instance.id);
    // 删除成功后，组件会随父组件列表更新自动移除，无需额外处理
  } catch (e) {
    // 用户取消或删除失败
    if (deleting.value) {
      deleting.value = false;
    }
  }
}
</script>

<style scoped>
.instance-card {
  padding: 8px;
  border-radius: 4px;
  cursor: pointer;
  margin-bottom: 4px;
  border: 1px solid transparent;
  transition: all 0.2s;
  position: relative;
  overflow: hidden;
}
.instance-card:hover {
  background: #f5f7fa;
}
.instance-card.active {
  background: #f0f9ff;
  border-color: #0ea5e9;
}
.instance-card.disabled {
  opacity: 0.6;
}
.instance-card.deleting {
  pointer-events: none; /* 防止删除期间任何点击 */
}
.deleting-mask {
  position: absolute;
  inset: 0;
  background: rgba(255,255,255,0.7);
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 20px;
  color: #409eff;
  z-index: 10;
}
.card-header {
  display: flex;
  align-items: center;
  gap: 6px;
}
.instance-name {
  flex: 1;
  font-size: 13px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.instance-sub {
  font-size: 12px;
  color: #64748b;
  margin-top: 4px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.client-icon {
  width: 16px;
  height: 16px;
  flex-shrink: 0;
}
.status-dot {
  display: inline-block;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  flex-shrink: 0;
}
.status-dot.green {
  background-color: #67c23a;
}
.status-dot.red {
  background-color: #f56c6c;
}
.status-dot.gray {
  background-color: #c0c4cc;
}
.action-icon {
  font-size: 14px;
  color: #94a3b8;
  cursor: pointer;
  flex-shrink: 0;
}
.action-icon:hover {
  color: #409eff;
}
.action-icon.is-disabled,
.star.is-disabled {
  color: #c0c4cc;
  cursor: not-allowed;
}
.star {
  font-size: 14px;
  color: #c0c4cc;
  cursor: pointer;
  flex-shrink: 0;
}
.star.active {
  color: #fbbf24;
}
</style>