import type { Page } from "@playwright/test";
import { expect, test } from "./_telegram";

const task = {
  id: 42,
  title: "Подготовить документы",
  project_id: null,
  priority: "medium",
  status: "todo",
  due_date: "2026-07-28",
  due_time: "18:00:00",
  end_date: null,
  end_time: null,
  recurrence: null,
  recurrence_json: null,
  has_reminders: true,
  description: null,
  progress: 0,
  pinned: false,
  tags: [],
  attachments: [],
  checkitems: [],
  reminders: [{ id: 1, task_id: 42, kind: "relative", offset_minutes: 30, at_time: null }],
  subtasks: [],
};

async function mockApp(page: Page, taskStatus = 200) {
  await page.addInitScript(() => localStorage.setItem("pwa_token", "e2e-token"));
  await page.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === "/api/tasks/42") {
      await route.fulfill({
        status: taskStatus,
        contentType: "application/json",
        body: taskStatus === 200 ? JSON.stringify(task) : JSON.stringify({ detail: "not found" }),
      });
      return;
    }
    if (url.pathname === "/api/projects") {
      await route.fulfill({ json: [] });
      return;
    }
    if (url.pathname === "/api/counts") {
      await route.fulfill({ json: { all: 0, today: 0, overdue: 0, tomorrow: 0, next7: 0, inbox: 0 } });
      return;
    }
    if (url.pathname === "/api/me") {
      await route.fulfill({ json: { id: 1, first_name: "Test" } });
      return;
    }
    await route.fulfill({ json: [] });
  });
}

test("opens a task from the Telegram reminder deep-link", async ({ page }) => {
  await mockApp(page);
  await page.goto("/app/?task=42&view=timeline#today");
  await expect(page.getByText("Подготовить документы")).toBeVisible();
  await expect(page).toHaveURL(/\/app\/\?view=timeline#today$/);

  await page.getByRole("button", { name: "Назад" }).click();
  await expect(page.locator(".detail-overlay")).toHaveCount(0);
  await page.reload();
  await expect(page.locator(".detail-overlay")).toHaveCount(0);
});

test("closes a missing task and keeps the main app available", async ({ page }) => {
  await mockApp(page, 404);
  await page.goto("/app/?task=42&view=timeline#today");
  await expect(page.locator(".detail-overlay")).toHaveCount(0);
  await expect(page.getByText("Задача больше недоступна")).toBeVisible();
  await expect(page).toHaveURL(/\/app\/\?view=timeline#today$/);
  await expect(page.locator(".app")).toBeVisible();

  await page.reload();
  await expect(page.locator(".detail-overlay")).toHaveCount(0);
  await expect(page.getByText("Задача больше недоступна")).toHaveCount(0);
});
