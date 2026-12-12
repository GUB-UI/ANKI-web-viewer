import { expect, test } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import JSZip from 'jszip'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const apkg = path.join(__dirname, 'fixtures/sample.apkg')
const modernApkg = path.join(__dirname, 'fixtures/sample-modern.apkg')

test.describe('Kioku MVP smoke', () => {
  test('import → study → custom → settings', async ({ page }) => {
    await page.goto('./')
    await expect(page.getByText('Kioku')).toBeVisible()
    await expect(page.getByText('デッキがありません')).toBeVisible()

    await page.getByRole('link', { name: 'インポート' }).click()
    await expect(page.getByRole('heading', { name: 'Import' })).toBeVisible()

    await page.locator('input[type="file"]').setInputFiles(apkg)
    await expect(page.getByText('Import完了')).toBeVisible({ timeout: 30000 })
    await page.getByRole('button', { name: 'デッキを見る' }).click()

    await expect(page.getByText('英語')).toBeVisible()
    await expect(page.getByText('Default')).toHaveCount(0)

    // Parent deck menu → study (includes all descendants)
    await page.getByRole('button', { name: 'メニュー' }).first().click()
    await page.getByRole('button', { name: '学習開始' }).click()

    await expect(page.getByRole('button', { name: '答えを見る' })).toBeVisible()
    await page.getByRole('button', { name: '答えを見る' }).click()
    await expect(page.locator('.rating-btn')).toHaveText([
      /Hard/,
      /Again/,
      /Good/,
      /Easy/,
    ])
    const dueBefore = await page.locator('.rating-btn.good small').textContent()
    expect(dueBefore).toBeTruthy()
    await page.getByRole('button', { name: /Good/ }).click()
    await expect(
      page
        .getByRole('button', { name: '答えを見る' })
        .or(page.getByRole('heading', { name: '完了' })),
    ).toBeVisible()

    await page.getByRole('link', { name: '戻る' }).click()
    await expect(page.getByText('英語')).toBeVisible()
    await expect(page.getByRole('heading', { name: '今日の単語' })).toBeVisible()
    await expect(page.getByRole('button', { name: '.md をダウンロード' })).toBeVisible()
    await expect(page.getByText('今日 · 勉強時間')).toBeVisible()

    await page.getByRole('button', { name: 'メニュー' }).first().click()
    await page.getByRole('button', { name: 'カスタム学習' }).click()
    await expect(page.getByRole('heading', { name: 'カスタム学習' })).toBeVisible()
    // sample fixture has one Again in revlog for card in Section1 under 英語
    await expect(page.getByText(/対象/)).toBeVisible()
    const failedLabel = page.locator('p', { hasText: '対象' })
    await expect(failedLabel).toContainText(/[1-9]/)

    // Changing the review range must not reset the unsaved daily limit.
    await page.locator('#new-limit').fill('42')
    await page.locator('#failed-days').fill('1')
    await expect(failedLabel).toContainText('0 cards')
    await expect(page.locator('#new-limit')).toHaveValue('42')
    await page.locator('#failed-days').fill('7')
    await page.getByRole('button', { name: '復習する' }).click()
    await expect(page.getByRole('heading', { name: '補強復習' })).toBeVisible()
    await page.getByRole('button', { name: '答えを見る' }).click()
    await page.getByRole('button', { name: /Good/ }).click()
    await expect(page.getByRole('heading', { name: '完了' })).toBeVisible()
    await expect(
      page.getByText('補強復習はスケジュールを変更していません。'),
    ).toBeVisible()

    await page.getByRole('link', { name: 'デッキへ戻る' }).click()
    await page.getByRole('link', { name: '設定' }).click()
    await expect(page.getByRole('heading', { name: '設定' })).toBeVisible()
    await expect(page.getByLabel('カードの音量')).toBeVisible()
    await expect(page.getByRole('button', { name: 'バックアップを書き出す' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'iCloudで共有' })).toBeVisible()
    await expect(page.getByText('自動では同期しません。')).toBeVisible()

    const downloadPromise = page.waitForEvent('download')
    await page.getByRole('button', { name: 'iCloudで共有' }).click()
    const download = await downloadPromise
    expect(download.suggestedFilename()).toMatch(/^kioku-backup-\d{4}-\d{2}-\d{2}\.zip$/)
    await expect(page.getByText('ファイルを書き出しました。')).toBeVisible()

    await page.locator('input[type="file"]').setInputFiles(apkg)
    await expect(page.getByRole('dialog')).toBeVisible()
    await expect(page.getByText('現在のデータと置き換えます')).toBeVisible()
    await page.getByRole('button', { name: 'キャンセル' }).click()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(page.getByText('復元が完了しました。')).toHaveCount(0)
  })

  test('records a backup only after a cancelled share is retried successfully', async ({ page }) => {
    await page.addInitScript(() => {
      let attempts = 0
      Object.defineProperty(navigator, 'canShare', { value: () => true })
      Object.defineProperty(navigator, 'share', {
        value: async () => {
          if (++attempts === 1) throw new DOMException('cancel', 'AbortError')
        },
      })
    })
    await page.goto('./')
    await page.getByRole('link', { name: '設定' }).click()
    const timestamp = page.locator('p').filter({ hasText: '最終バックアップ' })
    await page.getByRole('button', { name: 'iCloudで共有' }).click()
    await expect(page.locator('p[role="status"]')).toContainText('キャンセル')
    await expect(timestamp).toContainText('未作成')

    await page.getByRole('button', { name: '共有シートを開く' }).click()
    await expect(page.locator('p[role="status"]')).toContainText('共有しました')
    await page.reload()
    await expect(timestamp).toContainText(/\d{4}\/\d{2}\/\d{2}/)
  })

  test('deletes a deck after confirmation and keeps it when cancelled', async ({
    page,
  }) => {
    await page.goto('./')
    await page.getByRole('link', { name: 'インポート' }).click()
    await page.locator('input[type="file"]').setInputFiles(apkg)
    await expect(page.getByText('Import完了')).toBeVisible({ timeout: 30000 })
    await page.getByRole('button', { name: 'デッキを見る' }).click()
    await expect(page.getByText('英語', { exact: true })).toBeVisible()

    await page.getByRole('button', { name: 'メニュー' }).first().click()
    await page.getByRole('button', { name: 'デッキを削除' }).click()
    await expect(page.getByText('元に戻せません')).toBeVisible()
    await page.getByRole('button', { name: 'キャンセル' }).click()
    await expect(page.getByRole('button', { name: /英語/ }).first()).toBeVisible()
    await expect(page.getByText('デッキがありません')).toHaveCount(0)

    await page.getByRole('button', { name: 'メニュー' }).first().click()
    await page.getByRole('button', { name: 'デッキを削除' }).click()
    await page.getByRole('button', { name: '削除する' }).click()
    await expect(page.getByText('デッキがありません')).toBeVisible()
    await expect(page.getByRole('button', { name: /英語/ })).toHaveCount(0)
  })

  test('imports the real collection.anki21b from a modern package', async ({ page }) => {
    await page.goto('./')
    await page.getByRole('link', { name: 'インポート' }).click()
    await page.locator('input[type="file"]').setInputFiles(modernApkg)
    await expect(page.getByText('Import完了')).toBeVisible({ timeout: 30000 })
    await expect(page.getByText('6', { exact: true }).first()).toBeVisible()
    await page.getByRole('button', { name: 'デッキを見る' }).click()
    await expect(page.getByText('英語')).toBeVisible()
    await expect(page.getByText(/newer version of Anki/i)).toHaveCount(0)
    await expect(page.getByText('Default')).toHaveCount(0)
  })

  test('reloads and imports a deck with the network offline', async ({
    page,
    context,
  }) => {
    await page.goto('./')
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready
    })
    await page.reload()
    await context.setOffline(true)
    await page.reload()
    await expect(page.getByText('Kioku')).toBeVisible()
    await page.getByRole('link', { name: 'インポート' }).click()
    await page.locator('input[type="file"]').setInputFiles(apkg)
    await expect(page.getByText('Import完了')).toBeVisible({ timeout: 30000 })
    await page.getByRole('button', { name: 'デッキを見る' }).click()
    await page.getByRole('button', { name: 'メニュー' }).first().click()
    await page.getByRole('button', { name: '学習開始' }).click()
    await expect(page.getByRole('button', { name: '答えを見る' })).toBeVisible()
    await page.getByRole('link', { name: '戻る' }).click()
    await page.getByRole('link', { name: '設定' }).click()
    await expect(page.getByRole('button', { name: 'バックアップを書き出す' })).toBeVisible()
  })

  test('auto-flips after the configured countdown', async ({ page }) => {
    await page.goto('./')
    await page.getByRole('link', { name: 'インポート' }).click()
    await page.locator('input[type="file"]').setInputFiles(apkg)
    await expect(page.getByText('Import完了')).toBeVisible({ timeout: 30000 })
    await page.getByRole('button', { name: 'デッキを見る' }).click()

    await page.getByRole('link', { name: '設定' }).click()
    const autoFlipRow = page
      .locator('.row-between')
      .filter({ hasText: '自動で答えを表示' })
    await autoFlipRow.locator('select').selectOption('on')
    await page.locator('#auto-flip-seconds').fill('1')
    await page.getByRole('link', { name: '戻る' }).click()

    await page.getByRole('button', { name: 'メニュー' }).first().click()
    await page.getByRole('button', { name: '学習開始' }).click()
    await expect(page.locator('.auto-flip-countdown')).toBeVisible()
    await expect(page.locator('.rating-dock')).toBeVisible({ timeout: 3000 })
    await expect(page.locator('.rating-btn').first()).toBeDisabled()
    await expect(page.locator('.rating-btn').first()).toBeEnabled({ timeout: 1500 })
  })

  test('stats page counts a review in Today', async ({ page }) => {
    await page.goto('./')
    await page.getByRole('link', { name: '統計' }).click()
    await expect(page.getByRole('heading', { name: '統計' })).toBeVisible()
    await expect(page.getByRole('heading', { name: '今日' })).toBeVisible()

    await page.getByRole('link', { name: '戻る' }).click()
    await page.getByRole('link', { name: 'インポート' }).click()
    await page.locator('input[type="file"]').setInputFiles(apkg)
    await expect(page.getByText('Import完了')).toBeVisible({ timeout: 30000 })
    await page.getByRole('button', { name: 'デッキを見る' }).click()

    await page.getByRole('button', { name: 'メニュー' }).first().click()
    await page.getByRole('button', { name: '学習開始' }).click()
    await page.getByRole('button', { name: '答えを見る' }).click()
    await page.getByRole('button', { name: /Good/ }).click()
    await expect(
      page
        .getByRole('button', { name: '答えを見る' })
        .or(page.getByRole('heading', { name: '完了' })),
    ).toBeVisible()

    await page.getByRole('link', { name: '戻る' }).click()
    await page.getByRole('link', { name: '統計' }).click()
    await expect(page.getByText(/[1-9]\s*回/)).toBeVisible()
  })
})

test('backs up replaced media, resets with confirmation, and restores the archive', async ({ page }) => {
  await page.goto('./')
  const pkg = await JSZip.loadAsync(await readFile(apkg))
  for (const version of ['old', 'new']) {
    pkg.file('media', JSON.stringify({ 0: 'voice.mp3', 1: 'voice.mp3' }))
    pkg.file('0', 'duplicate')
    pkg.file('1', version)
    await page.getByRole('link', { name: 'インポート' }).click()
    await page.locator('input[type="file"]').setInputFiles({
      name: 'media.apkg',
      mimeType: 'application/zip',
      buffer: await pkg.generateAsync({ type: 'nodebuffer' }),
    })
    await page.getByRole('button', { name: 'デッキを見る' }).click()
  }
  await page.getByRole('link', { name: '設定' }).click()
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'バックアップを書き出す' }).click()
  const file = await (await download).path()
  const zip = await JSZip.loadAsync(await readFile(file))
  const media = JSON.parse(await zip.file('media-index.json')!.async('string'))
  expect(media).toHaveLength(1)
  expect(await zip.file(`media/${media[0].id}`)!.async('string')).toBe('new')
  await page.getByRole('button', { name: 'データ削除' }).click()
  await page.getByRole('button', { name: 'キャンセル' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.getByRole('button', { name: 'データ削除' }).click()
  await page.getByRole('button', { name: 'すべて削除する' }).click()
  await expect(page.getByText('データを削除しました。')).toBeVisible()
  await page.locator('input[type="file"]').setInputFiles(file)
  await page.getByRole('button', { name: '置き換えて復元' }).click()
  await expect(page.getByText('復元が完了しました。')).toBeVisible()
  await page.getByRole('link', { name: '戻る' }).click()
  await expect(page.getByText('英語', { exact: true })).toBeVisible()
})
