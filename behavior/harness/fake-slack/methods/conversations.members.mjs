export default (w) => ({ ok: true, members: w.users.map((u) => u.id), response_metadata: { next_cursor: '' } });
