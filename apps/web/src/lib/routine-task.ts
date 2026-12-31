/**
 * Tâches de la routine qui se cochent toutes seules (eau, protéines, forme du jour, mobilité) :
 * un seul passage pour les cocher et les décocher. L'appelant signale le moment où la condition
 * est atteinte, ou ne l'est plus : ce qui a été coché ou décoché à la main entre-temps reste.
 *
 * Passe par `window.Alpine` (exposé par main.ts) : les stores restent utilisables sans Alpine.
 */
interface Routine {
  tasks?: Array<{ id: string; done: boolean }>;
  taskEdits?: Record<string, { title?: string }>;
  complete?: (id: string, byUser?: boolean) => Promise<void>;
  undo?: (id: string) => Promise<void>;
}

/** L'une après l'autre : le store ignore une tâche dont l'écriture est encore en cours. */
let turn: Promise<unknown> = Promise.resolve();

/** Vrai si la tâche vient de changer ; masquée, renommée ou déjà dans cet état : rien. */
export function setRoutineTask(id: string, done: boolean): Promise<boolean> {
  const next = turn.then(async () => {
    const routine = globalThis.window?.Alpine?.store('vitalite') as Routine | undefined;
    const isDone = () => routine?.tasks?.find((t) => t.id === id)?.done;
    if (isDone() !== !done || routine?.taskEdits?.[id]?.title) return false;
    await (done ? routine?.complete?.(id, false) : routine?.undo?.(id));
    return isDone() === done;
  });
  const safe = next.catch(() => false); // routine indisponible : la tâche se coche à la main
  turn = safe;
  return safe;
}
