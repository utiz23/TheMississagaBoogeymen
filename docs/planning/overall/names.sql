set statement_timeout='20s';
copy (
select p.id as player_id, p.gamertag, (p.pinned_to_roster or p.ai_goalie_side is not null
  or exists (select 1 from ea_member_season_stats e where e.player_id = p.id)
  or exists (select 1 from historical_club_member_season_stats h where h.player_id = p.id)) as member
from players p where exists (select 1 from player_match_stats s where s.player_id = p.id) order by p.id
) to stdout with csv header;
