// Do not disturb, for the people asked about: nobody has it on.
export default (w, f) => ({ ok: true, users: Object.fromEntries(String(f.users || '').split(',').filter(Boolean).map((id) => [id, { dnd_enabled: false, next_dnd_start_ts: 0, next_dnd_end_ts: 0 }])) });
