/**
 * Journal quotidien (RPC `upsert_daily_log`) : le serveur écrit pour `auth.uid()`, le compte
 * de la SESSION du client partagé. Les deps d'un compte A peuvent encore servir quand la
 * session appartient à B (session expirée de A, puis connexion de B, avant la reconstruction
 * des deps) : la ligne de A partirait dans le compte de B. Refusé sans appel réseau.
 */
import { describe, expect, it, vi } from 'vitest';
import { SupabaseDailyLogSync } from '../../packages/adapter-web/src/supabase/SupabaseDailyLogSync';

const entry = { date: '2026-11-29', xpEarned: 40, tasksDone: 2, streakDay: 3 };

function clientSpy() {
  const rpc = vi.fn().mockResolvedValue({ data: null, error: null });
  return { client: { rpc } as never, rpc };
}

describe('SupabaseDailyLogSync : compte de la session', () => {
  it('session d’un autre compte : refusé, aucun appel au serveur', async () => {
    const { client, rpc } = clientSpy();
    const sync = new SupabaseDailyLogSync(client, 'u-alice', () => 'u-bob');
    await expect(sync.upsert(entry)).rejects.toThrow(/session/);
    expect(rpc).not.toHaveBeenCalled();
  });

  it('aucune session (expirée) : refusé, aucun appel au serveur', async () => {
    const { client, rpc } = clientSpy();
    const sync = new SupabaseDailyLogSync(client, 'u-alice', () => null);
    await expect(sync.upsert(entry)).rejects.toThrow(/session/);
    expect(rpc).not.toHaveBeenCalled();
  });

  it('session du compte : envoyé', async () => {
    const { client, rpc } = clientSpy();
    const sync = new SupabaseDailyLogSync(client, 'u-alice', () => 'u-alice');
    await sync.upsert(entry);
    expect(rpc).toHaveBeenCalledTimes(1);
  });
});
