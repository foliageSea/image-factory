<script setup lang="ts">
import { computed, ref } from 'vue'
import type { ConvertResult, OutputFormat } from '../../preload'

type Status = 'idle' | 'working' | 'done'

const formats: Array<{ value: OutputFormat; label: string }> = [
  { value: 'png', label: 'PNG' },
  { value: 'jpg', label: 'JPG' },
  { value: 'webp', label: 'WebP' },
  { value: 'ico', label: 'ICO' },
  { value: 'icns', label: 'ICNS' }
]

const outputSizeOptions = [16, 24, 32, 48, 64, 128, 256, 512, 1024]

const selectedFiles = ref<string[]>([])
const outputDirectory = ref('')
const selectedFormats = ref<OutputFormat[]>(['png', 'ico', 'icns'])
const selectedOutputSizes = ref<number[]>([32, 128, 256])
const results = ref<ConvertResult[]>([])
const status = ref<Status>('idle')
const errorMessage = ref('')
const isMaximized = ref(false)

const canConvert = computed(
  () =>
    selectedFiles.value.length > 0 &&
    outputDirectory.value &&
    selectedFormats.value.length > 0 &&
    selectedOutputSizes.value.length > 0
)

const successfulCount = computed(() => results.value.filter((result) => result.ok).length)
const failedCount = computed(() => results.value.filter((result) => !result.ok).length)
const totalJobs = computed(() => selectedFiles.value.length * selectedFormats.value.length)

function basename(path: string): string {
  return path.split(/[\\/]/).pop() || path
}

function toggleFormat(format: OutputFormat): void {
  if (selectedFormats.value.includes(format)) {
    selectedFormats.value = selectedFormats.value.filter((item) => item !== format)
    return
  }

  selectedFormats.value = [...selectedFormats.value, format]
}

function toggleOutputSize(size: number): void {
  if (selectedOutputSizes.value.includes(size)) {
    selectedOutputSizes.value = selectedOutputSizes.value.filter((item) => item !== size)
    return
  }

  selectedOutputSizes.value = [...selectedOutputSizes.value, size].sort((a, b) => a - b)
}

function resultOutputText(result: ConvertResult): string {
  if (!result.ok) return result.error || '转换失败'
  const paths = result.outputPaths ?? (result.outputPath ? [result.outputPath] : [])
  if (paths.length <= 1) return paths[0] || '已完成'
  return `${paths.length} files · ${paths[0]}`
}

async function selectImages(): Promise<void> {
  errorMessage.value = ''
  const files = await window.api.selectImages()
  if (files.length > 0) selectedFiles.value = files
}

async function selectOutputDirectory(): Promise<void> {
  errorMessage.value = ''
  const directory = await window.api.selectOutputDirectory()
  if (directory) outputDirectory.value = directory
}

async function convertImages(): Promise<void> {
  if (!canConvert.value || status.value === 'working') return

  status.value = 'working'
  errorMessage.value = ''
  results.value = []

  try {
    results.value = await window.api.convertImages({
      files: [...selectedFiles.value],
      outputDirectory: outputDirectory.value,
      formats: [...selectedFormats.value],
      outputSizes: [...selectedOutputSizes.value]
    })
    status.value = 'done'
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '转换任务失败'
    status.value = 'idle'
  }
}

async function toggleMaximize(): Promise<void> {
  isMaximized.value = await window.api.toggleMaximizeWindow()
}

async function minimizeWindow(): Promise<void> {
  await window.api.minimizeWindow()
}

async function closeWindow(): Promise<void> {
  await window.api.closeWindow()
}
</script>

<template>
  <div class="shell">
    <header class="titlebar">
      <div class="brand">
        <div>
          <strong>Image Factory</strong>
          <span>Format Console</span>
        </div>
      </div>
      <div class="window-actions">
        <button type="button" aria-label="最小化" @click="minimizeWindow">−</button>
        <button type="button" :aria-label="isMaximized ? '还原' : '最大化'" @click="toggleMaximize">
          {{ isMaximized ? '▣' : '□' }}
        </button>
        <button type="button" class="close" aria-label="关闭" @click="closeWindow">×</button>
      </div>
    </header>

    <main class="workspace">
      <section class="hero-panel">
        <div class="hero-copy">
          <h1>IMAGE FORMAT FACTORY</h1>
        </div>
        <div class="stats-strip" aria-label="任务统计">
          <div>
            <strong>{{ selectedFiles.length }}</strong>
            <span>Files</span>
          </div>
          <div>
            <strong>{{ selectedFormats.length }}</strong>
            <span>Formats</span>
          </div>
          <div>
            <strong>{{ totalJobs }}</strong>
            <span>Jobs</span>
          </div>
        </div>
      </section>

      <section class="factory-grid">
        <div class="input-panel panel">
          <div class="panel-head">
            <div>
              <p class="eyebrow">SOURCE</p>
              <h2>输入图片</h2>
            </div>
            <button type="button" class="secondary-button" @click="selectImages">选择图片</button>
          </div>

          <button type="button" class="drop-zone" @click="selectImages">
            <span class="drop-icon">+</span>
            <strong>添加图片</strong>
          </button>

          <div class="file-list" aria-live="polite">
            <article v-for="file in selectedFiles" :key="file" class="file-row">
              <span class="file-icon">IMG</span>
              <div>
                <strong>{{ basename(file) }}</strong>
                <span>{{ file }}</span>
              </div>
            </article>
            <p v-if="selectedFiles.length === 0" class="empty-state">尚未选择图片。</p>
          </div>
        </div>

        <aside class="settings-panel panel">
          <div class="panel-head compact">
            <div>
              <p class="eyebrow">OUTPUT</p>
              <h2>转换设置</h2>
            </div>
          </div>

          <div class="format-list">
            <button
              v-for="format in formats"
              :key="format.value"
              type="button"
              class="format-card"
              :class="{ active: selectedFormats.includes(format.value) }"
              @click="toggleFormat(format.value)"
            >
              <span>{{ format.label }}</span>
            </button>
          </div>

          <div class="size-box">
            <div class="setting-label">
              <label>输出尺寸</label>
              <span>{{ selectedOutputSizes.length }} selected</span>
            </div>
            <div class="size-grid">
              <button
                v-for="size in outputSizeOptions"
                :key="size"
                type="button"
                class="size-chip"
                :class="{ active: selectedOutputSizes.includes(size) }"
                @click="toggleOutputSize(size)"
              >
                {{ size }}
              </button>
            </div>
            <p v-if="selectedOutputSizes.length === 0" class="size-warning">至少选择一个输出尺寸。</p>
          </div>

          <div class="directory-box">
            <label>输出目录</label>
            <button type="button" class="directory-button" @click="selectOutputDirectory">
              {{ outputDirectory || '选择保存位置' }}
            </button>
          </div>

          <button
            type="button"
            class="primary-button"
            :disabled="!canConvert || status === 'working'"
            @click="convertImages"
          >
            {{ status === 'working' ? '转换中...' : '开始转换' }}
          </button>

          <p v-if="errorMessage" class="error-message">{{ errorMessage }}</p>
        </aside>
      </section>

      <section class="results-panel panel">
        <div class="panel-head">
          <div>
            <p class="eyebrow">RESULTS</p>
            <h2>转换结果</h2>
          </div>
          <div class="result-summary">
            <span class="success">{{ successfulCount }} 成功</span>
            <span class="failed">{{ failedCount }} 失败</span>
          </div>
        </div>

        <div class="result-table">
          <article v-for="result in results" :key="`${result.source}-${result.format}`" class="result-row">
            <span class="status-dot" :class="result.ok ? 'ok' : 'bad'"></span>
            <strong>{{ basename(result.source) }}</strong>
            <span>{{ result.format.toUpperCase() }}</span>
            <span>{{ resultOutputText(result) }}</span>
          </article>
          <p v-if="results.length === 0" class="empty-state">转换结果会显示在这里。</p>
        </div>
      </section>
    </main>
  </div>
</template>
