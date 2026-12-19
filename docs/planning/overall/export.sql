set statement_timeout='20s';
copy (
select 'us' side, g.slug, m.id mid, m.game_mode, m.result, m.score_for sf, m.score_against sa, extract(epoch from m.played_at)::bigint t, pms.player_id::text pid, (p.ai_goalie_side is not null) ai, pms.position, pms.is_goalie, pms.toi_seconds toi, pms.player_dnf dnf, pms.goals,pms.assists,pms.plus_minus pm,pms.shots,pms.shot_attempts att,pms.hits,pms.pim,pms.takeaways tk,pms.giveaways gv,pms.interceptions ic,pms.blocked_shots bs,pms.penalties_drawn pd,pms.faceoff_wins fw,pms.faceoff_losses fl,pms.pass_attempts pa,pms.pass_completions pc,pms.possession poss,pms.deflections df,pms.saves,pms.goals_against ga,pms.shots_against sha,pms.rating_offense ro,pms.rating_defense rd,pms.rating_teamplay rt
from player_match_stats pms join players p on p.id=pms.player_id join matches m on m.id=pms.match_id join game_titles g on g.id=m.game_title_id
union all
select 'opp', g.slug, m.id, m.game_mode, m.result, m.score_against, m.score_for, extract(epoch from m.played_at)::bigint, 'o:'||md5(coalesce(o.ea_player_id,'')||o.gamertag), false, o.position, o.is_goalie, o.toi_seconds, false, o.goals,o.assists,o.plus_minus,o.shots,o.shot_attempts,o.hits,o.pim,o.takeaways,o.giveaways,o.interceptions,o.blocked_shots,o.penalties_drawn,o.faceoff_wins,o.faceoff_losses,o.pass_attempts,o.pass_completions,o.possession,o.deflections,o.saves,o.goals_against,o.shots_against,o.rating_offense,o.rating_defense,o.rating_teamplay
from opponent_player_match_stats o join matches m on m.id=o.match_id join game_titles g on g.id=m.game_title_id
) to stdout with csv header;
