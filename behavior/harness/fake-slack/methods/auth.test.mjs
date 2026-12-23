export default (w) => ({ ok: true, url: `https://${w.team.domain}.slack.com/`, team: w.team.name, user: w.user(w.self).name, team_id: w.team.id, user_id: w.self });
