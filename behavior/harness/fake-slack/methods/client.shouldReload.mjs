// The build slk says it is, is the one Slack recommends: nothing to reload.
export default (w, f) => ({ ok: true, recommended_build_version: Number(f.build_version_ts) });
