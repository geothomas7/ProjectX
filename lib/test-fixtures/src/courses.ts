import { randomUUID } from "node:crypto";

export interface CourseFixture {
  id: string;
  userId: string;
  title: string;
  status: "draft" | "published";
  createdAt: Date;
}
export interface ModuleFixture {
  id: string;
  courseId: string;
  title: string;
  sortOrder: number;
}
export interface PageFixture {
  id: string;
  moduleId: string;
  title: string;
  sortOrder: number;
}
export interface BlockFixture {
  id: string;
  pageId: string;
  type: "text" | "image" | "video" | "quiz";
  content: Record<string, unknown>;
  sortOrder: number;
}

export function makeCourse(overrides: Partial<CourseFixture> = {}): CourseFixture {
  return {
    id: randomUUID(),
    userId: overrides.userId ?? randomUUID(),
    title: "Test course",
    status: "draft",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    ...overrides,
  };
}

export function makeModule(overrides: Partial<ModuleFixture> = {}): ModuleFixture {
  return {
    id: randomUUID(),
    courseId: overrides.courseId ?? randomUUID(),
    title: "Module 1",
    sortOrder: 0,
    ...overrides,
  };
}

export function makePage(overrides: Partial<PageFixture> = {}): PageFixture {
  return {
    id: randomUUID(),
    moduleId: overrides.moduleId ?? randomUUID(),
    title: "Page 1",
    sortOrder: 0,
    ...overrides,
  };
}

export function makeBlock(overrides: Partial<BlockFixture> = {}): BlockFixture {
  return {
    id: randomUUID(),
    pageId: overrides.pageId ?? randomUUID(),
    type: "text",
    content: { text: "Hello" },
    sortOrder: 0,
    ...overrides,
  };
}
