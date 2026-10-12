import { afterEach, describe, expect, it, vi } from "vitest";
import { attachmentUrl } from "../api";

vi.mock("./auth", () => ({ authHeaders: () => ({ Authorization: "Bearer secret-owner-token" }) }));

// Аудит ALEX 12.10 F043: ключ владельца уходил в адрес картинки (?token=). Теперь — заголовок, адрес показа — blob:.
describe("attachmentUrl", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("ключ — в заголовке, не в адресе; байты качаются один раз", async () => {
    const fetchMock = vi.fn(async () => new Response(new Blob(["png"]), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    URL.createObjectURL = vi.fn(() => "blob:planner/1");
    expect(await attachmentUrl(101)).toBe("blob:planner/1");
    expect(await attachmentUrl(101)).toBe("blob:planner/1");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/attachments/101/file");
    expect(url).not.toContain("secret-owner-token");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer secret-owner-token");
  });

  it("не вышло — следующий показ спрашивает снова", async () => {
    const fetchMock = vi.fn(async () => new Response("", { status: 401 }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(attachmentUrl(202)).rejects.toThrow("401");
    await expect(attachmentUrl(202)).rejects.toThrow("401");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
