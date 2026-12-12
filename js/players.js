let allPlayersData = [];
let rankedPlayersData = [];

function parseBestSpell(spell) {
    if (!spell || typeof spell !== "string") return { wickets: 0, runs: 0 };
    const s = spell.trim();
    if (s === "" || s === "0-0") return { wickets: 0, runs: 0 };
    const parts = s.includes('-') ? s.split('-') : s.includes('/') ? s.split('/') : [s, "0"];
    return {
        wickets: parseInt(parts[0] || "0", 10) || 0,
        runs: parseInt(parts[1] || "0", 10) || 0
    };
}

function calculateBattingRating(p) {
    const runs = Number(p.total_runs || 0);
    const innings = Number(p.innings || 0);
    const not_outs = Number(p.not_outs || 0);
    const balls = Number(p.balls_faced || 0);
    const outs = Math.max(innings - not_outs, 1);
    const average = runs / outs;
    const strikeRate = balls > 0 ? (runs / balls) * 100 : 0;

    const points =
        runs * 1 +
        average * 18 +
        strikeRate * 0.45 +
        (Number(p.highest_score) || 0) * 2;

    return {
        points: Math.round(points * 100) / 100,
        average: Math.round(average * 100) / 100,
        strikeRate: Math.round(strikeRate * 100) / 100
    };
}

function calculateBowlingRating(p, leagueAvgEconomy = 0, leagueAvgStrikeRate = 99999) {
    const totalWickets = Number(p.wickets || 0);
    const totalBalls = Number(p.total_balls_bowled || 0);
    const conceded = Number(p.total_runs_conceded || 0);
    const maidens = Number(p.maidens || 0);
    const threeWh = Number(p.three_wicket_hauls || 0);
    const fourWh = Number(p.four_wicket_hauls || 0);
    const fiveWh = Number(p.five_wicket_hauls || 0);
    const matches = Math.max(Number(p.matches || 0), 1);

    const oversDecimal = totalBalls > 0 ? (totalBalls / 6) : 0;
    const oversDisplay = totalBalls > 0 ? `${Math.floor(totalBalls / 6)}.${totalBalls % 6}` : "0.0";

    const economy = oversDecimal > 0 ? (conceded / oversDecimal) : 0;
    const bowlStrikeRate = totalWickets > 0 ? (totalBalls / totalWickets) : 99999;

    const best = parseBestSpell(p.best_spell);

    const econDelta = leagueAvgEconomy > 0 ? (leagueAvgEconomy - economy) : 0; 
    const srDelta = leagueAvgStrikeRate < 99999 ? (leagueAvgStrikeRate - bowlStrikeRate) : 0; 

    let points =
        totalWickets * 25 +                               
        (best.wickets || 0) * 15 -                         
        (best.runs || 0) * 0.12 +                         
        maidens * 8 +                                    
        threeWh * 9 + fourWh * 14 + fiveWh * 24;         


    points += Math.max(0, econDelta) * 10;               
    points += Math.max(0, srDelta) / 6; 

    points -= economy * 1.2;

    const wicketsPerMatch = totalWickets / matches;
    points += wicketsPerMatch * 8;

    return {
        points: Math.round(points * 100) / 100,
        economy: Math.round(economy * 100) / 100,
        strikeRate: totalWickets > 0 ? Math.round(bowlStrikeRate * 100) / 100 : "—",
        overs: oversDisplay,
        raw: {
            totalWickets, totalBalls, conceded, oversDecimal, wicketsPerMatch
        }
    };
}

function calculateAllrounderRating(bat, bowl) {
    if (!bat || !bowl) return 0;
    const raw = (bat * bowl) / 100;
    return Math.round(raw * 100) / 100;
}

function assignRanks(list, key, hideZero = false) {
    const sorted = [...list].sort((a, b) => {
        const A = Number(a[key] || 0);
        const B = Number(b[key] || 0);
        return B - A;
    });

    let rank = 1;
    let lastScore = null;
    let lastRank = 1;

    sorted.forEach(p => {
        const score = Number(p[key] || 0);
        if (hideZero && score <= 0) {
            p.temp_rank = null;
        } else {
            if (lastScore !== null && score === lastScore) {
                p.temp_rank = lastRank;
            } else {
                p.temp_rank = rank;
                lastRank = rank;
            }
        }
        lastScore = score;
        rank++;
    });

    return new Map(sorted.map(p => [p.player_id, p.temp_rank]));
}

function calculateRanks(players) {
    let list = players.map(p => {
        const bat = calculateBattingRating(p);
        return {
            ...p,
            batting_points: bat.points,
            batting_average: bat.average,
            batting_strike_rate: bat.strikeRate
        };
    });

    const battingRanks = assignRanks(list, "batting_points");

    let totalConceded = 0;
    let totalBallsAll = 0;
    let totalWicketsAll = 0;
    list.forEach(p => {
        totalConceded += Number(p.total_runs_conceded || 0);
        totalBallsAll += Number(p.total_balls_bowled || 0);
        totalWicketsAll += Number(p.wickets || 0);
    });
    const leagueAvgEconomy = totalBallsAll > 0 ? (totalConceded / (totalBallsAll / 6)) : 0;
    const leagueAvgStrikeRate = totalWicketsAll > 0 ? (totalBallsAll / totalWicketsAll) : 99999;

    list = list.map(p => {
        const bowl = calculateBowlingRating(p, leagueAvgEconomy, leagueAvgStrikeRate);
        return {
            ...p,
            bowling_points: bowl.points,
            bowling_economy: bowl.economy,
            bowling_strike_rate: bowl.strikeRate,
            bowling_overs_calc: bowl.overs
        };
    });

    const bowlingRanks = assignRanks(list, "bowling_points");

    list = list.map(p => {
        const ar = calculateAllrounderRating(p.batting_points || 0, p.bowling_points || 0);
        return {
            ...p,
            allrounder_points: ar
        };
    });

    const allrounderRanks = assignRanks(list, "allrounder_points", true);

    return list.map(p => ({
        ...p,
        batting_rank: battingRanks.get(p.player_id) || null,
        bowling_rank: bowlingRanks.get(p.player_id) || null,
        allrounder_rank: allrounderRanks.get(p.player_id) || null
    }));
}

function sortPlayersByName(players) {
    return [...players].sort((a, b) =>
        a.name.toUpperCase() < b.name.toUpperCase() ? -1 : 1
    );
}

function safeDisplay(v, fallback = "—") {
    if (v === null || v === undefined) return fallback;
    return String(v);
}

function createPlayerCard(player) {
    const imageUrl = player.profile_image_url || "images/default_player.jpg";

    const battingRankDisplay = player.batting_rank ? `#${player.batting_rank}` : "—";
    const bowlingRankDisplay = player.bowling_rank ? `#${player.bowling_rank}` : "—";
    const allrounderRankDisplay = player.allrounder_rank ? `#${player.allrounder_rank}` : "—";

    const battingAvg = player.batting_average || "—";
    const strikeRate = player.batting_strike_rate || "0.00";

    const bowlingEconomy = player.bowling_economy || "—";
    const bowlingSR = player.bowling_strike_rate || "—";
    const best = parseBestSpell(player.best_spell || "0-0");
    const bestSpellDisplay = `${best.wickets}-${best.runs}`;
    const overs = player.bowling_overs_calc || "0.0";

    return `
        <div class="player-card" style="padding:12px; border-radius:10px; background:linear-gradient(180deg,#0b1220,#061219); color:#e6eef8; box-shadow:0 6px 18px rgba(0,0,0,0.45);">
            <div style="display:flex; align-items:center; gap:12px;">
                <img src="${imageUrl}" style="width:80px; height:80px; object-fit:cover; border-radius:50%; border:2px solid rgba(0,200,180,0.2);">
                <div style="flex:1;">
                    <h3 style="margin:0; font-size:1.15rem;">${player.name}</h3>
                    ${historyButton(player.name, 'Match history')}

                    <div data-export-ranks style="display:flex; gap:14px; margin-top:4px;">
                        <div style="text-align:center;">
                            <div style="font-size:0.75rem; color:#FFD700;">Bat</div>
                            <div style="font-weight:700;">${battingRankDisplay}</div>
                        </div>
                        <div style="text-align:center;">
                            <div style="font-size:0.75rem; color:#C0C0C0;">Bowl</div>
                            <div style="font-weight:700;">${bowlingRankDisplay}</div>
                        </div>
                        <div style="text-align:center;">
                            <div style="font-size:0.75rem; color:#CD7F32;">AllR</div>
                            <div style="font-weight:700;">${allrounderRankDisplay}</div>
                        </div>
                    </div>

                    <div data-export-summary style="margin-top:6px; font-size:0.85rem; color:#bcd;">
                        Matches: ${safeDisplay(player.matches)} • Innings: ${safeDisplay(player.innings)}
                    </div>
                </div>
            </div>

            <div style="margin-top:10px; display:flex; gap:12px; flex-wrap:wrap;">
                <div data-export-section style="flex:1; min-width:160px;">
                    <div style="font-size:0.85rem; color:#9be7d6;">Batting</div>
                    <div style="font-weight:700;">Runs: ${safeDisplay(player.total_runs)}</div>
                    <div style="font-size:0.85rem; color:#cfe;">HS: ${safeDisplay(player.highest_score)} • 4s: ${safeDisplay(player.fours)} • 6s: ${safeDisplay(player.sixes)}</div>
                    <div style="font-size:0.85rem; color:#cfe; margin-top:4px;">Balls: ${safeDisplay(player.balls_faced)} • SR: ${strikeRate} • AVG: ${battingAvg}</div>
                </div>

                <div data-export-section style="flex:1; min-width:160px;">
                    <div style="font-size:0.85rem; color:#9be7d6;">Bowling</div>
                    <div style="font-weight:700;">Wickets: ${safeDisplay(player.wickets)}</div>
                    <div style="font-size:0.85rem; color:#cfe;">Best: ${bestSpellDisplay} • Overs: ${overs}</div>
                    <div style="font-size:0.85rem; color:#cfe; margin-top:4px;">Econ: ${bowlingEconomy} • SR: ${bowlingSR}</div>
                    <div style="font-size:0.85rem; color:#cfe; margin-top:4px;">3W: ${safeDisplay(player.three_wicket_hauls)} • 4W: ${safeDisplay(player.four_wicket_hauls)} • 5W: ${safeDisplay(player.five_wicket_hauls)}</div>
                </div>

                <div style="flex-basis:100%; height:1px; background:rgba(255,255,255,0.1); margin:6px 0;"></div>

                <div data-export-points style="width:100%; display:flex; justify-content:space-between; flex-wrap:wrap; font-size:0.85rem; color:#bcd;">
                    <div>Bat Points: ${safeDisplay(player.batting_points)}</div>
                    <div>Bowl Points: ${safeDisplay(player.bowling_points)}</div>
                    <div>AllR Points: ${safeDisplay(player.allrounder_points)}</div>
                </div>
            </div>
            <button type="button" class="download-player-stats" style="margin-top:12px; padding:6px 10px; background:#102b30; color:#9be7d6; border:1px solid #376168; border-radius:4px; cursor:pointer;">
                <span aria-hidden="true">&#10515;</span> <span>Download stats</span>
            </button>
        </div>
    `;
}

async function downloadPlayerStats(card) {
    const name = card.querySelector('h3').textContent.trim();
    const fields = element => Array.from(element.children, child => child.textContent.trim());

    const canvas = document.createElement('canvas');
        canvas.width = 863;
        canvas.height = 718;
    const context = canvas.getContext('2d');
        const accent = '#02f4d4';
        const muted = '#bbcddd';
        const primary = '#e6eef8';
        await document.fonts.ready;
        const family = getComputedStyle(card).fontFamily;
        function write(text, left, baseline, width, size, color, weight = 500) {
            context.font = `${weight} ${size}px ${family}`;
            context.fillStyle = color;
            context.fillText(text, left, baseline, width);
            return Math.min(width, context.measureText(text).width);
        }
        function bar(left, top, width, height, color) {
            context.fillStyle = color;
            context.fillRect(left, top, width, height);
        }
        context.fillStyle = '#101825';
    context.fillRect(0, 0, canvas.width, canvas.height);
        context.beginPath();
        context.roundRect(5, 1, 857, 711, 18);
        const background = context.createLinearGradient(0, 0, 0, canvas.height);
        background.addColorStop(0, '#0b1220');
        background.addColorStop(1, '#061219');
        context.fillStyle = background;
        context.fill();
        context.strokeStyle = accent;
        context.lineWidth = 2;
        context.stroke();
        context.save();
        context.clip();
        bar(5, 0, 857, 10, '#00d4b7');
        context.restore();
    const portrait = new Image();
    portrait.crossOrigin = 'anonymous';
    portrait.src = card.querySelector('img').src;
    try {
        await portrait.decode();
    } catch {
        portrait.src = 'images/default_player.jpg';
        await portrait.decode();
    }
    const crop = Math.min(portrait.naturalWidth, portrait.naturalHeight);
    context.save();
    context.beginPath();
    context.arc(110, 173, 78, 0, 2 * Math.PI);
    context.clip();
    context.drawImage(portrait, (portrait.naturalWidth - crop) / 2, (portrait.naturalHeight - crop) / 2,
        crop, crop, 32, 95, 156, 156);
    context.restore();
    context.strokeStyle = '#153d40';
    context.lineWidth = 4;
    context.stroke();
    write(name, 214, 67, 624, 37, accent, 700);
    bar(214, 106, 624, 4, '#164c50');
    const history = card.querySelector('[data-history-player]');
    if (history) bar(214, 159, write(history.textContent.trim(), 214, 153, 624, 32, accent), 3, accent);
    let rankLeft = 214;
    Array.from(card.querySelector('[data-export-ranks]').children).forEach((rank, index) => {
        const [label, value] = fields(rank);
        const labelWidth = write(label, rankLeft, 208, 160, 24, ['#ffd700', '#c0c0c0', '#cd7f32'][index]);
        const valueWidth = write(value, rankLeft, 252, 160, 34, primary, 700);
        rankLeft += Math.max(labelWidth, valueWidth) + 30;
    });
    write(card.querySelector('[data-export-summary]').textContent.trim(), 214, 307, 624, 27, muted);

    card.querySelectorAll('[data-export-section]').forEach((section, index) => {
        const left = index === 0 ? 30 : 446;
        const [heading, total, ...details] = fields(section);
        write(heading, left, 369, 392, 27, '#9be7d6');
        write(total, left, 416, 392, 32, primary, 700);
        let baseline = 459;
        details.forEach((line, row) => {
            context.font = `500 27px ${family}`;
            const split = line.lastIndexOf(' ');
            const wrap = context.measureText(line).width > 392 && split > 0 && baseline <= 551 - (details.length - row - 1) * 50;
            write(wrap ? line.slice(0, split) : line, left, baseline, 392, 27, '#ccffee');
            if (wrap) {
                baseline += 42;
                write(line.slice(split + 1), left, baseline, 392, 27, '#ccffee');
            }
            baseline += 50;
        });
    });
    bar(30, 607, 808, 2, '#263239');
    const points = fields(card.querySelector('[data-export-points]'));
    context.font = `500 27px ${family}`;
    const widths = points.map(text => context.measureText(text).width);
    const scale = Math.min(1, 776 / widths.reduce((sum, width) => sum + width, 0));
    const gap = (808 - widths.reduce((sum, width) => sum + width * scale, 0)) / (points.length - 1);
    let pointLeft = 30;
    points.forEach((text, index) => {
        pointLeft += write(text, pointLeft, 675, widths[index] * scale, 27, muted) + gap;
    });
    const link = document.createElement('a');
    link.download = `${name.replace(/[^\p{L}\p{M}\p{N}-]+/gu, '-').replace(/^-+|-+$/g, '') || 'player'}-stats.png`;
    link.href = canvas.toDataURL('image/png');
    document.body.append(link);
    link.click();
    link.remove();
}

function renderPlayerCards(players) {
    const container = document.getElementById("player-cards-container");
    if (!container) return;
    container.innerHTML = players.map(createPlayerCard).join("");
}


function filterPlayers() {
    const searchInput = document.getElementById('player-search');
    const searchTerm = searchInput.value.toLowerCase();
    const sortSelect = document.getElementById('sort-by-select');

    let tempSorted = [...rankedPlayersData];
    switch (sortSelect.value) {
        case 'name':
            tempSorted = sortPlayersByName(rankedPlayersData);
            break;
        case 'batting_rank':
            tempSorted.sort((a, b) => a.batting_rank - b.batting_rank);
            break;
        case 'bowling_rank':
            tempSorted.sort((a, b) => a.bowling_rank - b.bowling_rank);
            break;
        case 'allrounder_rank':
            tempSorted.sort((a, b) => a.allrounder_rank - b.allrounder_rank);
            break;
        case 'total_runs':
            tempSorted.sort((a, b) => b.total_runs - a.total_runs);
            break;
        case 'highest_score':
            tempSorted.sort((a, b) => b.highest_score - a.highest_score);
            break;
        case 'wickets':
            tempSorted.sort((a, b) => b.wickets - a.wickets);
            break;
        case 'sixes':
            tempSorted.sort((a, b) => (b.sixes || 0) - (a.sixes || 0));
            break;
            case 'fours':
            tempSorted.sort((a, b) => (b.fours || 0) - (a.fours || 0));
            break;
        case 'economy':
            tempSorted.sort((a, b) => {
                const aEcon = a.bowling_economy > 0 ? a.bowling_economy : Infinity;
                const bEcon = b.bowling_economy > 0 ? b.bowling_economy : Infinity;
                return aEcon - bEcon;
            });
            break;
        case 'batting_strike_rate':
            tempSorted.sort((a, b) => {
                const aSR = a.batting_strike_rate || 0;
                const bSR = b.batting_strike_rate || 0;
                return bSR - aSR;
            });
            break;
    }

    const filteredPlayers = tempSorted.filter(player =>
        player.name.toLowerCase().includes(searchTerm)
    );

    renderPlayerCards(filteredPlayers);
}

async function initPlayerStats() {
    const data = await fetchSPLData();
    if (data) enablePlayerHistory(data);
    if (data && data.players) {
        allPlayersData = data.players.map(p => ({ ...p }));
        rankedPlayersData = sortPlayersByName(calculateRanks(allPlayersData));
        renderPlayerCards(rankedPlayersData);

        document.getElementById('player-cards-container').addEventListener('click', event => {
            const button = event.target.closest('.download-player-stats');
            if (button) downloadPlayerStats(button.closest('.player-card'));
        });

        document.getElementById('sort-by-select').addEventListener('change', () => {
            filterPlayers();
        });
    }
}

document.addEventListener("DOMContentLoaded", initPlayerStats);
