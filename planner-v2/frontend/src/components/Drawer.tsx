import { useState, type RefObject } from "react";
import { ProjectTreePanel } from "./ProjectTreePanel";
import type { ActiveList } from "../types";

/**
 * Навигация-шторка (левый оверлей). Хром (затемнение + панель) вокруг общего ProjectTreePanel (variant="drawer").
 * Тот же контент, что и на табе «Списки» (variant="screen") — одна сущность, два входа.
 *
 * Шторка всегда в разметке: закрытая — за левым краем (visibility скрыта), открывается и закрывается переходом, а за
 * пальцем её ведёт lib/drawerSwipe.ts (как в AURA). Данные — при каждом открытии (seq).
 */
export function Drawer({
  open, seq, active, onSelect, onClose, onDragActiveChange, rootRef, panelRef, backdropRef,
}: {
  open: boolean;
  /** Номер открытия — панель берёт свежие данные. */
  seq: number;
  active: ActiveList;
  /** Выбор списка/проекта: меняет активный список (закрытие — через onAfterSelect). */
  onSelect: (a: ActiveList) => void;
  onClose: () => void;
  /** Перенос проекта идёт — жест шторки выключен. */
  onDragActiveChange?: (active: boolean) => void;
  rootRef: RefObject<HTMLDivElement>;
  panelRef: RefObject<HTMLDivElement>;
  backdropRef: RefObject<HTMLDivElement>;
}) {
  const [dragging, setDragging] = useState(false);

  return (
    <div className="drawer-root" data-open={open ? "true" : "false"} ref={rootRef}>
      <div className="drawer-backdrop" ref={backdropRef} onClick={onClose} />
      <div className={`drawer ${dragging ? "dragging" : ""}`} ref={panelRef} role="dialog" aria-modal="true" aria-label="Списки и проекты">
        <ProjectTreePanel
          active={active}
          onSelect={onSelect}
          variant="drawer"
          seq={seq}
          onAfterSelect={onClose}
          onDragActiveChange={(a) => { setDragging(a); onDragActiveChange?.(a); }}
        />
      </div>
    </div>
  );
}
