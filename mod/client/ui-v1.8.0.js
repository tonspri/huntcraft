// Huntcraft v1.8.0: the Auto Combat window (api.ui.window) and the small movable status panel.
import { defaultProfile, normalizeProfile, NEVER_MAX, skillKind, slotForKey, validKey, VERSION, WEAPON_NAMES, AMMO_NAMES } from './engine-v1.8.0.js';

// Never fight back, give almost nothing, and take 1 damage a hit: the usual "leave them alone" list.
const PLANTS = [[1078, 'Red Plant'], [1079, 'Blue Plant'], [1080, 'Green Plant'], [1081, 'Yellow Plant'], [1082, 'White Plant'], [1083, 'Shining Plant'], [1084, 'Black Mushroom'], [1085, 'Red Mushroom']];
const SUPPORT_URL = 'https://buymeacoffee.com/miisteryap';
// Size choices, like Item Collection: the window in pixels and the text as a factor. Kept per browser.
export const SIZES = {
	window: { small: [560, 500], normal: [640, 560], large: [760, 640], largest: [900, 740] },
	text: { small: 0.9, normal: 1, large: 1.15, largest: 1.3 },
};
const SIZE_NAMES = { small: 'Small', normal: 'Normal', large: 'Large', largest: 'Largest' };
const SIZE_KEY = 'ui-size-v1';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
// Job families (the first-job line the server reports), the skill prefixes of every job in them, and a suggested
// starter setup, strongest first. Only skills the character has learned are used; gear checks skip the ones the
// equipped weapon can't use. Entries: [skill, use, condition, value].
const FAMILIES = {
	novice: { name: 'Novice', pre: ['NV'], setup: [] },
	swordman: { name: 'Swordsman', pre: ['SM', 'KN', 'CR', 'LK', 'PA', 'RK', 'LG', 'DK', 'IG'], setup: [
		['LK_AURABLADE', 'buff'], ['LK_CONCENTRATION', 'buff'], ['KN_TWOHANDQUICKEN', 'buff'], ['KN_ONEHAND', 'buff'],
		['CR_SPEARQUICKEN', 'buff'], ['RK_ENCHANTBLADE', 'buff'], ['CR_REFLECTSHIELD', 'buff'], ['SM_ENDURE', 'buff'],
		['SM_MAGNUM', 'self', 'mobs_ge', 3],
		['RK_HUNDREDSPEAR', 'attack'], ['RK_SONICWAVE', 'attack'], ['LG_CANNONSPEAR', 'attack'], ['LG_BANISHINGPOINT', 'attack'],
		['LK_SPIRALPIERCE', 'attack'], ['PA_SHIELDCHAIN', 'attack'], ['CR_SHIELDBOOMERANG', 'attack'], ['CR_HOLYCROSS', 'attack'],
		['KN_BOWLINGBASH', 'attack'], ['KN_PIERCE', 'attack'], ['KN_SPEARSTAB', 'attack'], ['SM_BASH', 'attack']] },
	mage: { name: 'Mage', pre: ['MG', 'WZ', 'SA', 'HW', 'PF', 'WL', 'SO', 'AG', 'EM'], setup: [
		['MG_ENERGYCOAT', 'buff'],
		['WZ_STORMGUST', 'attack', 'mobs_ge', 3], ['WZ_VERMILION', 'attack', 'mobs_ge', 3], ['WZ_METEOR', 'attack', 'mobs_ge', 3],
		['WZ_HEAVENDRIVE', 'attack', 'mobs_ge', 2],
		['WL_SOULEXPANSION', 'attack'], ['WL_HELLINFERNO', 'attack'], ['HW_NAPALMVULCAN', 'attack'], ['WZ_JUPITEL', 'attack'],
		['WZ_EARTHSPIKE', 'attack'], ['MG_FIREBOLT', 'attack'], ['MG_COLDBOLT', 'attack'], ['MG_LIGHTNINGBOLT', 'attack'],
		['MG_SOULSTRIKE', 'attack'], ['MG_NAPALMBEAT', 'attack']] },
	archer: { name: 'Archer', pre: ['AC', 'HT', 'BA', 'DC', 'SN', 'CG', 'RA', 'MI', 'WM', 'WH', 'TR'], setup: [
		['AC_CONCENTRATION', 'buff'], ['SN_SIGHT', 'buff'], ['SN_WINDWALK', 'buff'],
		['RA_AIMEDBOLT', 'attack'], ['RA_ARROWSTORM', 'attack'], ['AC_SHOWER', 'attack', 'mobs_ge', 3], ['SN_SHARPSHOOTING', 'attack'], ['HT_BLITZBEAT', 'attack'],
		['BA_MUSICALSTRIKE', 'attack'], ['DC_THROWARROW', 'attack'], ['AC_DOUBLE', 'attack']] },
	acolyte: { name: 'Acolyte', pre: ['AL', 'PR', 'MO', 'HP', 'CH', 'AB', 'SR', 'CD', 'IQ'], setup: [
		['AL_HEAL', 'self', 'hp_le', 60],
		['HP_ASSUMPTIO', 'buff'], ['AL_BLESSING', 'buff'], ['AL_INCAGI', 'buff'], ['PR_KYRIE', 'buff'], ['PR_IMPOSITIO', 'buff'],
		['PR_MAGNIFICAT', 'buff'], ['AL_ANGELUS', 'buff'], ['PR_GLORIA', 'buff'],
		['AB_ADORAMUS', 'attack'], ['AB_JUDEX', 'attack'], ['SR_DRAGONCOMBO', 'attack'], ['AL_HOLYLIGHT', 'attack']] },
	merchant: { name: 'Merchant', pre: ['MC', 'BS', 'AM', 'WS', 'CR', 'NC', 'GN', 'MT', 'BO'], setup: [
		['WS_OVERTHRUSTMAX', 'buff'], ['BS_OVERTHRUST', 'buff'], ['BS_ADRENALINE', 'buff'], ['MC_LOUD', 'buff'],
		['GN_CART_TORNADO', 'self', 'mobs_ge', 2],
		['NC_AXEBOOMERANG', 'attack'], ['NC_BOOSTKNUCKLE', 'attack'], ['CR_ACIDDEMONSTRATION', 'attack'], ['AM_ACIDTERROR', 'attack'],
		['MC_MAMMONITE', 'attack']] },
	thief: { name: 'Thief', pre: ['TF', 'AS', 'ASC', 'RG', 'ST', 'GC', 'SC', 'ABC', 'SHC'], setup: [
		['AS_ENCHANTPOISON', 'buff'], ['ASC_EDP', 'buff'], ['AS_POISONREACT', 'buff'],
		['ASC_BREAKER', 'attack'], ['GC_CROSSIMPACT', 'attack'], ['SHC_SAVAGE_IMPACT', 'attack'], ['ABC_UNLUCKY_RUSH', 'attack'],
		['AS_SONICBLOW', 'attack'], ['GC_ROLLINGCUTTER', 'attack'], ['GC_CROSSRIPPERSLASHER', 'attack'], ['SC_TRIANGLESHOT', 'attack'],
		['SC_FATALMENACE', 'attack'], ['RG_BACKSTAP', 'attack'], ['AC_DOUBLE', 'attack'], ['TF_POISON', 'attack']] },
	taekwon: { name: 'Taekwon', pre: ['TK', 'SG', 'SL', 'SJ', 'SP', 'SKE', 'SOA'], setup: [] },
	gunslinger: { name: 'Gunslinger', pre: ['GS', 'RL', 'NW'], setup: [
		['GS_INCREASING', 'buff'], ['GS_DESPERADO', 'self', 'mobs_ge', 3],
		['GS_TRACKING', 'attack'], ['GS_PIERCINGSHOT', 'attack'], ['GS_RAPIDSHOWER', 'attack']] },
	ninja: { name: 'Ninja', pre: ['NJ', 'KO', 'OB', 'SS'], setup: [
		['NJ_KOUENKA', 'attack'], ['NJ_HYOUSENSOU', 'attack'], ['NJ_HUUMA', 'attack'], ['NJ_KUNAI', 'attack'], ['NJ_SYURIKEN', 'attack']] },
	summoner: { name: 'Summoner', pre: ['SU'], setup: [] },
};
// v1.8.0: renewal jobs.
const RENEWAL = {
	swordman: [
		['DK_CHARGINGPIERCE', 'buff'], ['DK_SERVANTWEAPON', 'buff'], ['IG_HOLY_SHIELD', 'buff'], ['LG_PRESTIGE', 'buff'],
		['RK_IGNITIONBREAK', 'self', 'mobs_ge', 3],
		['DK_HACKANDSLASHER', 'attack'], ['DK_MADNESS_CRUSHER', 'attack'], ['DK_STORMSLASH', 'attack'], ['DK_SERVANT_W_PHANTOM', 'attack'],
		['IG_GRAND_JUDGEMENT', 'attack'], ['IG_OVERSLASH', 'attack'], ['IG_SHIELD_SHOOTING', 'attack'], ['IG_JUDGEMENT_CROSS', 'attack']],
	mage: [
		['AG_CLIMAX', 'buff'], ['WL_RECOGNIZEDSPELL', 'buff'],
		['AG_CRYSTAL_IMPACT', 'self', 'mobs_ge', 3],
		['AG_SOUL_VC_STRIKE', 'attack'], ['AG_STORM_CANNON', 'attack'], ['AG_CRIMSON_ARROW', 'attack'], ['AG_ROCK_DOWN', 'attack'],
		['EM_PSYCHIC_STREAM', 'attack'], ['SO_VARETYR_SPEAR', 'attack'], ['WL_JACKFROST', 'attack'], ['WL_CRIMSONROCK', 'attack']],
	archer: [
		['WH_CALAMITYGALE', 'buff'], ['RA_FEARBREEZE', 'buff'], ['RA_UNLIMIT', 'buff'],
		['WH_CRESCIVE_BOLT', 'attack'], ['WH_HAWKBOOMERANG', 'attack'], ['WH_HAWKRUSH', 'attack'], ['WH_GALESTORM', 'attack'],
		['TR_RHYTHMSHOOTING', 'attack'], ['TR_ROSEBLOSSOM', 'attack'], ['TR_METALIC_FURY', 'attack'], ['WM_METALICSOUND', 'attack'],
		['RA_WUGSTRIKE', 'attack']],
	acolyte: [
		['IQ_POWERFUL_FAITH', 'buff'], ['CD_ARGUTUS_TELUM', 'buff'], ['CD_ARGUTUS_VITA', 'buff'], ['AB_CLEMENTIA', 'buff'], ['AB_CANTO', 'buff'],
		['AB_PRAEFATIO', 'buff'], ['SR_RAISINGDRAGON', 'buff'],
		['MO_BODYRELOCATION', 'self'], ['IQ_EXPOSION_BLASTER', 'attack'],
		['CD_ARBITRIUM', 'attack'], ['CD_FRAMEN', 'attack'], ['CD_PETITIO', 'attack'], ['CD_EFFLIGO', 'attack'], ['IQ_FIRST_BRAND', 'attack'],
		['SR_KNUCKLEARROW', 'attack']],
	merchant: [
		['NC_ACCELERATION', 'buff'], ['GN_CARTBOOST', 'buff'],
		['MT_AXE_STOMP', 'self', 'mobs_ge', 2],
		['MT_SPARK_BLASTER', 'attack'], ['MT_TRIPLE_LASER', 'attack'], ['MT_RUSH_STRIKE', 'attack'], ['MT_POWERFUL_SWING', 'attack'],
		['BO_MAYHEMIC_THORNS', 'attack'], ['NC_POWERSWING', 'attack'], ['NC_VULCANARM', 'attack'], ['GN_CARTCANNON', 'attack'],
		['GN_SPORE_EXPLOSION', 'attack']],
	thief: [
		['SHC_SHADOW_EXCEED', 'buff'], ['SHC_POTENT_VENOM', 'buff'], ['ABC_FROM_THE_ABYSS', 'buff'], ['ABC_ABYSS_SLAYER', 'buff'],
		['SHC_IMPACT_CRATER', 'self', 'mobs_ge', 3],
		['SHC_ETERNAL_SLASH', 'attack'], ['SHC_SHADOW_STAB', 'attack'], ['SHC_FATAL_SHADOW_CROW', 'attack'], ['SHC_CROSS_SLASH', 'attack'],
		['ABC_DEFT_STAB', 'attack'], ['ABC_FRENZY_SHOT', 'attack'], ['ABC_CHAIN_REACTION_SHOT', 'attack'], ['GC_DARKCROW', 'attack']],
	taekwon: [
		['SKE_ENCHANTING_SKY', 'buff'], ['SOA_SOUL_OF_HEAVEN_AND_EARTH', 'buff'], ['SOA_TALISMAN_OF_WARRIOR', 'buff'], ['SP_SOULREAPER', 'buff'],
		['SJ_LIGHTOFSUN', 'buff'],
		['SKE_NOON_BLAST', 'attack'], ['SKE_SUNSET_BLAST', 'attack'], ['SKE_STAR_BURST', 'attack'], ['SKE_RISING_SUN', 'attack'],
		['SOA_TALISMAN_OF_BLUE_DRAGON', 'attack'], ['SOA_TALISMAN_OF_RED_PHOENIX', 'attack'], ['SJ_PROMINENCEKICK', 'attack'],
		['SP_SWHOO', 'attack'], ['SP_SHA', 'attack'], ['SP_CURSEEXPLOSION', 'attack'], ['SL_SMA', 'attack'], ['SL_STIN', 'attack']],
	gunslinger: [
		['RL_HEAT_BARREL', 'buff'], ['RL_P_ALTER', 'buff'], ['NW_AUTO_FIRING_LAUNCHER', 'buff'],
		['NW_THE_VIGILANTE_AT_NIGHT', 'self', 'mobs_ge', 3], ['RL_FIREDANCE', 'self', 'mobs_ge', 3],
		['NW_ONLY_ONE_BULLET', 'attack'], ['NW_SPIRAL_SHOOTING', 'attack'], ['NW_MAGAZINE_FOR_ONE', 'attack'], ['NW_WILD_SHOT', 'attack'],
		['RL_MASS_SPIRAL', 'attack'], ['RL_BANISHING_BUSTER', 'attack'], ['RL_AM_BLAST', 'attack'], ['RL_SLUGSHOT', 'attack']],
	ninja: [
		['KO_IZAYOI', 'buff'],
		['SS_KAGEGISSEN', 'attack'], ['SS_RAIDENPOU', 'attack'], ['SS_SEKIENHOU', 'attack'], ['SS_KINRYUUHOU', 'attack'],
		['KO_JYUMONJIKIRI', 'attack'], ['KO_SETSUDAN', 'attack'], ['KO_HUUMARANKA', 'attack'], ['NJ_KASUMIKIRI', 'attack'], ['NJ_BAKUENRYU', 'attack']],
	summoner: [
		['SU_ARCLOUSEDASH', 'buff'], ['SU_FRESHSHRIMP', 'buff'], ['SU_TUNAPARTY', 'buff'], ['SH_TEMPORARY_COMMUNION', 'buff'],
		['SH_HYUN_ROK_CANNON', 'attack'], ['SH_CHUL_HO_SONIC_CLAW', 'attack'], ['SH_CHUL_HO_BATTERING', 'attack'], ['SU_SVG_SPIRIT', 'attack'],
		['SU_LUNATICCARROTBEAT', 'attack'], ['SU_PICKYPECK', 'attack'], ['SU_SCAROFTAROU', 'attack'], ['SU_SV_STEMSPEAR', 'attack'], ['SU_BITE', 'attack']],
	novice: [
		['HN_BREAKINGLIMIT', 'buff'], ['HN_RULEBREAK', 'buff'], ['AL_BLESSING', 'buff'], ['AL_INCAGI', 'buff'],
		['AL_HEAL', 'self', 'hp_le', 60], ['HN_HELLS_DRIVE', 'self', 'mobs_ge', 3],
		['HN_MEGA_SONIC_BLOW', 'attack'], ['HN_SHIELD_CHAIN_RUSH', 'attack'], ['HN_SPIRAL_PIERCE_MAX', 'attack'], ['HN_JUPITEL_THUNDER_STORM', 'attack'],
		['HN_NAPALM_VULCAN_STRIKE', 'attack'], ['HN_DOUBLEBOWLINGBASH', 'attack'], ['SM_BASH', 'attack'], ['MG_FIREBOLT', 'attack'],
		['MG_COLDBOLT', 'attack'], ['MG_LIGHTNINGBOLT', 'attack']],
};
for (const [f, list] of Object.entries(RENEWAL)) FAMILIES[f].setup.unshift(...list);
FAMILIES.archer.pre.push('WA');
FAMILIES.summoner.pre.push('SH');
FAMILIES.novice.pre.push('HN');
// A newer skill that gives the same buff as an older one: when the newer one is picked, the older one is left out.
export const REPLACES = { AB_CLEMENTIA: 'AL_BLESSING', AB_CANTO: 'AL_INCAGI', AB_PRAEFATIO: 'PR_KYRIE' };
export { FAMILIES };
for (const f of Object.values(FAMILIES)) f.re = new RegExp(`^(${f.pre.join('|')})_`);
// What a skill uses up, shown under it so nothing is spent without the player knowing.
const COSTS = {
	MC_MAMMONITE: 'costs zeny', AM_ACIDTERROR: 'uses an Acid Bottle', CR_ACIDDEMONSTRATION: 'uses Acid and Bottle Grenades',
	PR_ASPERSIO: 'uses a Holy Water', HT_BLITZBEAT: 'needs a falcon', GS_INCREASING: 'uses coins', GS_DESPERADO: 'uses coins',
	NC_AXEBOOMERANG: 'needs a Mado Gear', NC_BOOSTKNUCKLE: 'needs a Mado Gear', NC_POWERSWING: 'needs a Mado Gear', NC_VULCANARM: 'needs a Mado Gear',
	NC_ACCELERATION: 'needs a Mado Gear', GN_CARTBOOST: 'needs a cart', GN_CARTCANNON: 'needs a cart, uses Cannonballs',
	AB_ADORAMUS: 'uses a Blue Gemstone', RL_HEAT_BARREL: 'uses coins', RL_P_ALTER: 'uses coins and a Holy Bullet',
	WH_HAWKRUSH: 'needs a hawk', WH_HAWKBOOMERANG: 'needs a hawk', RA_WUGSTRIKE: 'needs a warg', NJ_KUNAI: 'uses Kunai', NJ_SYURIKEN: 'uses Shuriken',
	ASC_EDP: 'uses a Poison Bottle',
};

// Restyles the frame the client draws around the window (same shadow root), like Item Collection.
const FRAME_STYLE = `
.frame { background: #dfe6fa; border: 1px solid #7f97d8; border-radius: 12px; box-shadow: 0 10px 34px rgba(36, 44, 96, .45); }
.title { height: 30px; padding: 0 8px 0 14px; border: 0; color: #fff; font-size: 13px; letter-spacing: .3px; text-shadow: 0 1px 2px rgba(30, 40, 110, .7);
	background: linear-gradient(90deg, #4f74d6, #7b9cec 55%, #b7a4ec); }
.close { width: 18px; height: 18px; border: 1px solid rgba(255, 255, 255, .8); border-radius: 50%; background: rgba(255, 255, 255, .22); color: #fff;
	line-height: 15px; transition: transform .14s ease, background .14s ease; }
.close:hover { background: #ef7f8f; transform: scale(1.12); }
.close:active { transform: scale(.92); }
.body { overflow: hidden; }
:host { width: min(var(--hc-w, 640px), calc(100vw - 8px)) !important; height: min(var(--hc-h, 560px), calc(100vh - 8px)) !important; }
`;

const CSS = `
* { box-sizing: border-box; }
.root { --ink: #47476b; --soft: #7d7fa3; --blue: #4f7fe0; --blue-deep: #3559bd; --gold: #eeb044; --line: rgba(120, 138, 205, .35); --cream: rgba(255, 253, 246, .86);
	position: relative; display: flex; flex-direction: column; gap: 8px; height: 100%; padding: 8px 10px; color: var(--ink); overflow: hidden;
	font: 12px/1.35 "Segoe UI", Tahoma, Verdana, sans-serif; font-size: 12px;
	background: radial-gradient(ellipse 240px 70px at 14% 92%, rgba(255, 255, 255, .85), transparent), radial-gradient(ellipse 300px 90px at 84% 8%, rgba(255, 255, 255, .7), transparent),
		radial-gradient(ellipse 200px 60px at 62% 58%, rgba(255, 255, 255, .45), transparent), linear-gradient(160deg, #c9d6f8 0%, #dfd8f6 42%, #f5dfe9 76%, #fdeedd 100%); }
button { font: inherit; color: inherit; }
.glass { background: var(--cream); border: 1px solid rgba(255, 255, 255, .95); border-radius: 12px; box-shadow: 0 2px 10px rgba(80, 90, 160, .16); }
.head { display: flex; align-items: center; gap: 10px; padding: 6px 12px; }
.head img { width: 26px; height: 26px; image-rendering: pixelated; }
.head .name { font-weight: 700; color: var(--blue-deep); font-size: 13px; }
.head .live { margin-left: auto; display: flex; align-items: center; gap: 6px; color: var(--soft); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 70%; }
.main { flex: 1; display: flex; gap: 8px; min-height: 0; }
.rail { width: calc(104px * var(--ts, 1)); display: flex; flex-direction: column; gap: 5px; flex: none; }
.rail hr { width: 100%; margin: 3px 0; border: 0; border-top: 1px solid var(--line); }
.nav { display: flex; align-items: center; justify-content: center; gap: 5px; width: 100%; padding: 7px 6px; border: 1px solid rgba(255, 255, 255, .95); border-radius: 13px;
	background: rgba(255, 255, 255, .78); cursor: pointer; font-weight: 600; transition: transform .14s ease, box-shadow .14s ease, background .14s ease, color .14s ease; }
.nav:hover { transform: translateX(2px); box-shadow: 0 3px 9px rgba(79, 110, 200, .3); }
.nav:not(.on):hover { background: #fff; }
.nav:active { transform: scale(.96); }
.nav.on { color: #fff; border-color: rgba(255, 255, 255, .6); background: linear-gradient(#6d97ee, var(--blue-deep)); box-shadow: 0 2px 8px rgba(53, 89, 189, .45), inset 0 1px 0 rgba(255, 255, 255, .45); }
.rail .info { color: var(--soft); font-size: 10px; line-height: 1.4; padding: 0 4px; }
.panes { flex: 1; min-width: 0; display: flex; }
.pane { flex: 1; min-width: 0; overflow: auto; padding: 8px 12px; display: none; scrollbar-width: thin; scrollbar-color: #a9b8e6 transparent; }
.pane.on { display: block; animation: fade .2s ease; }
@keyframes fade { from { opacity: 0; transform: translateY(3px); } to { opacity: 1; transform: none; } }
h4 { margin: 10px 0 5px; font-size: 12px; color: var(--blue-deep); display: flex; align-items: center; gap: 6px; }
h4::after { content: ''; flex: 1; border-top: 1px solid var(--line); }
h4:first-child { margin-top: 2px; }
label { cursor: pointer; }
.row { display: flex; align-items: center; gap: 6px; margin: 4px 0; flex-wrap: wrap; }
.muted { color: var(--soft); font-size: 11px; }
.warn { color: #c0563a; font-size: 11px; }
.ok { color: #2f8a55; font-size: 11px; }
input[type=number] { width: 54px; }
input[type=text], input[type=number], select { font: inherit; color: var(--ink); border: 1px solid var(--line); border-radius: 10px; padding: 2px 7px; background: #fff; outline: 0; transition: border-color .15s ease, box-shadow .15s ease; }
input[type=text]:focus, input[type=number]:focus, select:focus { border-color: var(--blue); box-shadow: 0 0 0 3px rgba(79, 127, 224, .2); }
input[type=checkbox], input[type=radio] { accent-color: var(--blue-deep); }
button.b { padding: 3px 12px; border: 1px solid var(--line); border-radius: 12px; background: #fff; cursor: pointer; transition: transform .14s ease, box-shadow .14s ease, background .14s ease; }
button.b:hover:not(:disabled) { transform: translateY(-1px); box-shadow: 0 3px 8px rgba(79, 110, 200, .25); }
button.b:active:not(:disabled) { transform: scale(.95); }
button.b.primary { color: #fff; font-weight: 700; border-color: rgba(255, 255, 255, .6); background: linear-gradient(#6d97ee, var(--blue-deep)); box-shadow: 0 2px 8px rgba(53, 89, 189, .4), inset 0 1px 0 rgba(255, 255, 255, .45); }
button.b.gold { color: #5a3d06; font-weight: 700; border-color: #e3b45a; background: linear-gradient(#ffe7a8, var(--gold)); }
button.b.danger { color: #9b2f3f; border-color: rgba(239, 127, 143, .6); }
button.b.danger:hover:not(:disabled) { background: #fde8eb; }
button.b:disabled { opacity: .45; cursor: default; }
table { width: 100%; border-collapse: separate; border-spacing: 0 4px; }
td, th { padding: 3px 2px; text-align: left; font-size: 11px; vertical-align: middle; }
th { color: var(--soft); font-weight: 600; }
tr.sk td { background: #fff; border-top: 1px solid var(--line); border-bottom: 1px solid var(--line); }
tr.sk td:first-child { border-left: 1px solid var(--line); border-radius: 10px 0 0 10px; }
tr.sk td:last-child { border-right: 1px solid var(--line); border-radius: 0 10px 10px 0; }
td.n { width: 18px; }
td.name b { color: var(--ink); }
td.name .k { display: inline-block; min-width: 18px; padding: 0 4px; border-radius: 7px; background: linear-gradient(#6d97ee, var(--blue-deep)); color: #fff; font-size: 10px; font-weight: 700; text-align: center; margin-right: 4px; }
td.name .k.srv { background: linear-gradient(#ffe7a8, var(--gold)); color: #5a3d06; }
.mini { width: 18px; height: 18px; border: 1px solid var(--line); background: #fff; border-radius: 50%; cursor: pointer; font-size: 9px; padding: 0; color: var(--blue-deep); transition: transform .12s ease, background .12s ease; }
.mini:hover { transform: scale(1.12); background: #e8effd; }
.mini.x:hover { background: #ef7f8f; color: #fff; }
.mobs { max-height: 220px; overflow: auto; display: grid; grid-template-columns: repeat(auto-fill, minmax(170px, 1fr)); gap: 4px; padding: 2px; scrollbar-width: thin; }
.mobs label { display: flex; gap: 6px; align-items: center; padding: 4px 8px; border: 1px solid var(--line); border-radius: 10px; background: #fff; transition: box-shadow .14s ease; }
.mobs label:hover { box-shadow: 0 3px 8px rgba(79, 110, 200, .25); }
.mobs label:has(input:checked) { border-color: var(--blue); background: #e8effd; }
.mobs label.never { background: #f4f4f8; color: #a5a7c2; cursor: default; }
.mobs label.never .nme { text-decoration: line-through; }
.mobs label .mini { margin-left: auto; flex: none; }
.tiles { display: grid; grid-template-columns: repeat(4, 1fr); gap: 6px; }
.tile { padding: 7px 10px; border: 1px solid var(--line); border-radius: 12px; background: #fff; }
.tile b { display: block; font-size: 16px; color: var(--blue-deep); white-space: nowrap; }
.tile small { display: block; font-size: 10px; color: var(--soft); }
.mobs .lv { color: var(--soft); width: 38px; flex: none; }
.cards { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; }
.card { padding: 8px 10px; border: 1px solid var(--line); border-radius: 12px; background: #fff; cursor: pointer; transition: box-shadow .14s ease, transform .14s ease; }
.card:hover { transform: translateY(-1px); box-shadow: 0 3px 9px rgba(79, 110, 200, .25); }
.card:has(input:checked) { border-color: var(--blue); background: #e8effd; box-shadow: 0 0 0 2px rgba(79, 127, 224, .25); }
.card b { display: block; color: var(--blue-deep); }
.chips { display: flex; flex-wrap: wrap; gap: 5px; }
.chip { padding: 2px 9px; border-radius: 10px; border: 1px solid var(--line); background: #fff; font-size: 11px; }
.chip.yes { border-color: rgba(47, 138, 85, .45); background: #e6f6ec; color: #2f6b47; }
.chip.no { color: #a5a7c2; }
button.chip { cursor: pointer; font: inherit; font-size: 11px; }
button.chip:hover { border-color: var(--blue, #4a78d8); }
button.chip.off { text-decoration: line-through; color: #a5a7c2; background: #f4f4f8; }
button.chip.ask { border-style: dashed; color: #8a6d1f; background: #fff8e6; }
.ic { width: 24px; height: 24px; flex: none; image-rendering: pixelated; border-radius: 6px; background: linear-gradient(#eef2fc, #dfe6fa); border: 1px solid var(--line); vertical-align: middle; object-fit: contain; }
.ic.big { width: 28px; height: 28px; }
.sst { display: block; font-size: 10px; }
.sst.ok { color: #2f8a55; }
.sst.bad { color: #c0563a; }
td.name .nm { display: flex; align-items: center; gap: 7px; }
td.name { min-width: 135px; }
td.name .muted, td.name .warn { font-size: 10px; }
tr.sk select { max-width: 92px; padding: 2px 4px; }
tr.sk input[type=number] { width: 40px; padding: 2px 4px; }
tr.sk td:last-child { white-space: nowrap; width: 60px; padding-right: 6px; }
.job { color: var(--blue-deep); font-size: 11px; padding: 1px 9px; border-radius: 10px; background: #e8effd; border: 1px solid rgba(79, 127, 224, .35); }
.skgrid { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 5px; }
.skchip { display: flex; align-items: center; gap: 7px; padding: 4px 8px; border: 1px solid var(--line); border-radius: 12px; background: #fff; cursor: pointer; text-align: left; transition: transform .14s ease, box-shadow .14s ease; }
.skchip:hover:not(:disabled) { transform: translateY(-1px); box-shadow: 0 3px 8px rgba(79, 110, 200, .25); border-color: var(--blue); }
.skchip:disabled { opacity: .5; cursor: help; }
.skchip span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.skchip small { display: block; color: var(--soft); font-size: 10px; }
.coffee { flex: none; padding: 0 10px; line-height: 18px; border: 1px solid rgba(214, 160, 70, .6); border-radius: 11px; font-size: 11px; color: #8a5a12; background: linear-gradient(#fff6df, #fbe6bb); cursor: pointer; transition: transform .13s ease, box-shadow .13s ease, filter .13s ease; }
.coffee:hover { transform: translateY(-1px); filter: brightness(1.04); box-shadow: 0 3px 8px rgba(190, 130, 40, .35); }
.coffee:active { transform: scale(.96); }
.pills { display: flex; gap: 5px; flex-wrap: wrap; }
.pill { padding: 3px 11px; border: 1px solid var(--line); border-radius: 12px; background: #fff; cursor: pointer; transition: transform .14s ease, box-shadow .14s ease; }
.pill:hover { transform: translateY(-1px); box-shadow: 0 3px 8px rgba(79, 110, 200, .25); }
.pill.on { color: var(--blue-deep); font-weight: 600; border-color: var(--blue); background: #e8effd; }
.foot { display: flex; align-items: center; gap: 6px; padding: 6px 10px; }
.foot .st { flex: 1; min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; font-weight: 600; }
.dot { display: inline-block; width: 9px; height: 9px; border-radius: 50%; background: #b8bdd8; margin-right: 6px; vertical-align: middle; }
.dot.on { background: #4cc77f; box-shadow: 0 0 6px #4cc77f; }
`;

const HUD_CSS = `
:host { position: fixed; z-index: 8990; font: 11px "Segoe UI", Tahoma, sans-serif; }
.hud { display: flex; align-items: center; gap: 6px; padding: 4px 6px 4px 4px; border: 1px solid rgba(255, 255, 255, .95); border-radius: 14px; color: #47476b; box-sizing: border-box; width: 280px; max-width: 100vw; cursor: grab; touch-action: none; user-select: none;
	background: linear-gradient(160deg, rgba(201, 214, 248, .96), rgba(245, 223, 233, .96)); box-shadow: 0 4px 14px rgba(36, 44, 96, .35); }
.grip { width: 24px; height: 24px; background: no-repeat center/100% 100%; image-rendering: pixelated; flex: none; }
.hud.drag { cursor: grabbing; }
.txt { flex: 1; min-width: 0; line-height: 1.2; }
.txt b { display: block; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-size: 11px; color: #3559bd; }
.txt span { display: block; font-size: 10px; color: #7d7fa3; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
button { font: 700 11px "Segoe UI", Tahoma, sans-serif; border: 1px solid rgba(255, 255, 255, .6); border-radius: 11px; color: #fff; padding: 3px 10px; cursor: pointer; flex: none;
	background: linear-gradient(#6d97ee, #3559bd); box-shadow: 0 2px 6px rgba(53, 89, 189, .4); transition: transform .12s ease; }
button:hover { transform: translateY(-1px); }
button:active { transform: scale(.95); }
button.stop { background: linear-gradient(#f59aa7, #d9566a); box-shadow: 0 2px 6px rgba(217, 86, 106, .4); }
button.gear { padding: 3px 7px; color: #3559bd; background: #fff; border-color: rgba(120, 138, 205, .35); box-shadow: none; font-weight: 400; }
`;

export function createUI(api, engine, { catalog, pictures, onResetBadge = () => {}, log = () => {} }) {
	const byAegis = new Map(Object.entries(catalog).map(([id, c]) => [c.a, Number(id)]));
	let charId = 0, charName = '';
	let draft = defaultProfile();
	let learned = null; // Map id -> lv
	let mapList = null; // { map, list }
	let dirty = false;
	let tab = 'combat';

	// ---------------------------------------------------------------- storage
	const profileKey = (id) => `profile-v1:${id}`;
	const indexKey = 'profiles-index-v1';
	const readIndex = () => { try { const v = api.preferences.get(indexKey, {}); return v && typeof v === 'object' ? v : {}; } catch { return {}; } };
	function loadProfile() {
		try { draft = normalizeProfile(api.preferences.get(profileKey(charId), null)); } catch { draft = defaultProfile(); }
		dirty = false;
	}
	function saveProfile() {
		draft = normalizeProfile(draft);
		draft.savedAt = Date.now();
		try {
			api.preferences.set(profileKey(charId), draft);
			const idx = readIndex();
			idx[charId] = { name: charName, savedAt: draft.savedAt };
			api.preferences.set(indexKey, idx);
			dirty = false;
			renderTab();
			flash('Saved');
			return true;
		} catch (err) {
			flash('Could not save: ' + (err?.message || err));
			return false;
		}
	}

	// v1.8.0: monster ticks count at once, for the running hunt and the next Start; other edits still wait for Save.
	// With nothing saved yet there is no hunt to change: Save & Start saves them with the rest (false).
	function applyMobs() {
		try {
			const p = api.preferences.get(profileKey(charId), null);
			if (!p) return false;
			p.hunt = { ...p.hunt, mobs: draft.hunt.mobs, never: draft.hunt.never };
			api.preferences.set(profileKey(charId), p);
		} catch (err) { flash('Could not save: ' + (err?.message || err)); return false; }
		engine.setMobs(draft.hunt.mobs, draft.hunt.never);
		return true;
	}

	function mobsChanged() { if (applyMobs()) { renderTab(); renderFoot(engine.view()); } else changed(); }
	// Never hunt these, on any map: they are unticked here too.
	function setNever(list) {
		const h = draft.hunt;
		const add = list.filter((n) => !h.never.some((x) => x.id === n.id));
		if (h.never.length + add.length > NEVER_MAX) { flash(`At most ${NEVER_MAX} monsters in the never-hunt list`); return; }
		h.never = [...h.never, ...add];
		const map = currentMap(), left = (h.mobs[map] || []).filter((id) => !h.never.some((n) => n.id === id));
		if (left.length) h.mobs[map] = left; else delete h.mobs[map];
		mobsChanged();
	}

	// ---------------------------------------------------------------- window
	// A new id (v1.0 remembered a narrower size), sized for the rail layout.
	const win = api.ui.window({ id: 'huntcraft-v12', title: 'Huntcraft — Auto Combat', width: 640, height: 560, resizable: false });
	const body = win.body;
	body.style.padding = '0';
	const frameRoot = body.getRootNode();
	if (frameRoot !== document && frameRoot.append) {
		const style = document.createElement('style');
		style.textContent = FRAME_STYLE;
		frameRoot.append(style);
	}
	body.innerHTML = `<style>${CSS.replace(/font-size: (\d+)px/g, 'font-size: calc($1px * var(--ts, 1))')}</style>
	<div class="root">
		<div class="glass head"><img src="${pictures.rest}" alt=""><span class="name">Huntcraft</span><span class="muted">Auto Combat</span>
			<span class="live"><span class="dot"></span><span class="headst">Stopped</span></span>
			<button class="coffee" title="Buy DaggerHashimoto a coffee">\u2615 Support the author</button></div>
		<div class="main">
			<div class="rail">
				<button class="nav on" data-tab="combat">⚔ Combat</button>
				<button class="nav" data-tab="hunt">🗺 Hunting</button>
				<button class="nav" data-tab="recovery">❤ Recovery</button>
				<button class="nav" data-tab="loot">💰 Loot</button>
				<button class="nav" data-tab="session">📊 Session</button>
				<button class="nav" data-tab="profile">★ Profile</button>
				<hr>
				<div class="info">Save &amp; Start begins the hunt where you stand. Stop gives everything back to you.</div>
			</div>
			<div class="glass panes">
				<div class="pane on" data-pane="combat"></div>
				<div class="pane" data-pane="hunt"></div>
				<div class="pane" data-pane="recovery"></div>
				<div class="pane" data-pane="loot"></div>
				<div class="pane" data-pane="session"></div>
				<div class="pane" data-pane="profile"></div>
			</div>
		</div>
		<div class="glass foot"><span class="st"><span class="dot"></span><span class="stt">Stopped</span></span>
			<button class="b" data-act="save">Save</button><button class="b primary" data-act="savestart">Save &amp; Start</button><button class="b danger" data-act="stop">Stop</button></div>
	</div>`;
	const $ = (sel) => body.querySelector(sel);
	const pane = (name) => body.querySelector(`[data-pane="${name}"]`);

	// ---- sizes
	let size = { window: 'normal', text: 'normal' };
	try { const v = api.preferences.get(SIZE_KEY, null); if (v && typeof v === 'object') size = { ...size, ...v }; } catch {}
	const sizeOf = (key) => (Object.hasOwn(SIZES[key], size[key]) ? size[key] : 'normal');
	function applySize() {
		const [w, h] = SIZES.window[sizeOf('window')];
		frameRoot.host?.style.setProperty('--hc-w', `${w}px`);
		frameRoot.host?.style.setProperty('--hc-h', `${h}px`);
		$('.root')?.style.setProperty('--ts', String(SIZES.text[sizeOf('text')]));
	}
	applySize();

	// ---- support the author: the app's game window refuses to open pages, so the link is copied there
	const copyLink = () => copyText(SUPPORT_URL);
	async function copyText(text) {
		try { await navigator.clipboard.writeText(text); return true; } catch {}
		const box = document.createElement('textarea');
		box.value = text;
		box.style.cssText = 'position:fixed;left:-999px';
		document.body.append(box);
		box.select();
		let copied = false;
		try { copied = document.execCommand('copy'); } catch {}
		box.remove();
		return copied;
	}
	let supportReset = 0;
	$('.coffee').addEventListener('click', async (event) => {
		const button = event.currentTarget;
		let page = null;
		try { page = window.open(SUPPORT_URL, '_blank'); } catch {}
		if (page) { page.opener = null; return; }
		button.textContent = (await copyLink()) ? 'Link copied! Paste it in your browser' : SUPPORT_URL.replace('https://', '');
		clearTimeout(supportReset);
		supportReset = setTimeout(() => { button.textContent = '\u2615 Support the author'; }, 6000);
	});

	// ---- skill icons from the player's own game data (the Skill window's pictures)
	const icons = new Map();
	function iconFor(id) {
		if (!icons.has(id)) {
			icons.set(id, (async () => {
				const a = catalog[id]?.a;
				if (!a || typeof api.screens?.image !== 'function') return null;
				for (const name of [a.toLowerCase(), a]) {
					try { const url = await api.screens.image(`item/${name}.bmp`); if (url) return url; } catch {}
				}
				return null;
			})());
		}
		return icons.get(id);
	}
	function paintIcons(root) {
		for (const img of root.querySelectorAll('img[data-icon]')) {
			const id = Number(img.dataset.icon);
			iconFor(id).then((url) => { if (url && img.isConnected) img.src = url; else if (!url) img.style.visibility = 'hidden'; });
		}
	}
	const icon = (id, big) => `<img class="ic${big ? ' big' : ''}" data-icon="${id}" alt="">`;
	let flashTimer = 0, flashText = '';
	function flash(text) { flashText = text; clearTimeout(flashTimer); flashTimer = setTimeout(() => { flashText = ''; renderFoot(engine.view()); }, 2500); renderFoot(engine.view()); }

	body.addEventListener('click', (e) => {
		const t = e.target.closest('button');
		if (!t) return;
		if (t.dataset.tab) { tab = t.dataset.tab; for (const b of body.querySelectorAll('.rail [data-tab]')) b.classList.toggle('on', b === t); for (const p of body.querySelectorAll('.pane')) p.classList.toggle('on', p.dataset.pane === tab); renderTab(); return; }
		const act = t.dataset.act;
		if (act) onAction(act, t);
	});
	body.addEventListener('change', (e) => onChange(e.target));
	body.addEventListener('input', (e) => { if (e.target.matches('input[type=text][data-f="toggleKey"], input[data-f="search"], input[data-f="lootSearch"]')) onChange(e.target); });

	function onAction(act, el) {
		const list = draft.combat.skills;
		const i = Number(el.dataset.i);
		switch (act) {
			case 'save': if (saveProfile() && engine.isRunning()) engine.setProfile(draft); break;
			case 'savestart': if (saveProfile()) engine.start(draft); break;
			case 'stop': engine.stop('Stopped'); break;
			case 'up': if (i > 0) { [list[i - 1], list[i]] = [list[i], list[i - 1]]; changed(); } break;
			case 'down': if (i < list.length - 1) { [list[i + 1], list[i]] = [list[i], list[i + 1]]; changed(); } break;
			case 'del': list.splice(i, 1); changed(); break;
			case 'size': size[el.dataset.k] = el.dataset.v; try { api.preferences.set(SIZE_KEY, size); } catch {} applySize(); renderTab(); break;
			case 'add': {
				const id = Number(el.dataset.id);
				if (!id) return;
				if (list.length >= 12) { flash('At most 12 skills'); return; }
				if (list.some((s) => s.id === id)) { flash('Already in the list'); return; }
				list.push(newEntry(id));
				changed();
				break;
			}
			case 'reloadSkills': refreshLearned(true); break;
			case 'suggest': suggestJob(); break;
			case 'reloadMobs': refreshMobs(); break;
			case 'loadDrops': refreshDrops(true); break;
			case 'lootNone': delete draft.loot.items[currentMap()]; changed(); break;
			case 'allMobs': delete draft.hunt.mobs[currentMap()]; mobsChanged(); break;
			case 'never': setNever([{ id: Number(el.dataset.id), name: el.dataset.name }]); break;
			case 'plants': setNever(PLANTS.map(([id, name]) => ({ id, name }))); break;
			case 'unnever': draft.hunt.never = draft.hunt.never.filter((n) => n.id !== Number(el.dataset.id)); mobsChanged(); break;
			case 'copyFrom': {
				const from = $('[data-f="copyFrom"]')?.value;
				if (!from) return;
				try { const p = api.preferences.get(profileKey(from), null); if (p) { const keepMobs = draft.hunt.mobs, keepNever = draft.hunt.never; draft = normalizeProfile(p); draft.hunt.mobs = { ...draft.hunt.mobs, ...keepMobs }; draft = normalizeProfile({ ...draft, hunt: { ...draft.hunt, never: [...keepNever, ...draft.hunt.never] } }); changed(); flash('Copied — press Save to keep it'); } } catch {}
				break;
			}
			case 'reset': if (confirmReset(el)) { draft = defaultProfile(); changed(); flash('Defaults restored — press Save to keep them'); } break;
			case 'captureKey': captureKey(el); break;
			case 'diag': copyText(JSON.stringify(engine.diagnostics(), null, 1)).then((ok) => { el.textContent = ok ? 'Copied!' : 'Could not copy'; setTimeout(() => { el.textContent = 'Copy diagnostics'; }, 3000); }); break;
			case 'resetBadge': onResetBadge(); flash('The badge is back by RODEX'); break;
			case 'tpCheck': engine.refreshTpInfo().then(() => renderTab()); break;
			case 'potCheck': engine.refreshPotions().then(() => renderTab()); break;
			case 'ibCheck': engine.refreshItemBuffs().then(() => renderTab()); break;
			case 'healSkill': draft.recovery.healSkill = !draft.recovery.healSkill; changed(); break;
			case 'potSkip': {
				const id = Number(el.dataset.id), r = draft.recovery;
				r.skipItems = r.skipItems.includes(id) ? r.skipItems.filter((x) => x !== id) : [...r.skipItems, id];
				changed();
				break;
			}
			case 'potKind': { // an item the mod doesn't know: not used -> HP -> SP -> not used
				const id = Number(el.dataset.id), k = draft.recovery.itemKinds;
				const next = { '': 'h', h: 's', s: '' }[k[id] || ''];
				if (next) k[id] = next; else delete k[id];
				changed();
				break;
			}
		}
	}
	function confirmReset(el) {
		if (el.dataset.armed) return true;
		el.dataset.armed = '1';
		el.textContent = 'Click again to reset';
		setTimeout(() => { delete el.dataset.armed; el.textContent = 'Reset to defaults'; }, 3000);
		return false;
	}
	function captureKey(el) {
		el.textContent = 'Press a key…';
		const handler = (e) => {
			e.preventDefault(); e.stopImmediatePropagation();
			removeEventListener('keydown', handler, true);
			if (e.code !== 'Escape') { draft.keys.toggle = e.code; changed(); } else renderTab();
		};
		addEventListener('keydown', handler, true);
	}
	function changed() { dirty = true; renderTab(); renderFoot(engine.view()); }

	function onChange(el) {
		const f = el.dataset.f;
		if (!f) return;
		const i = Number(el.dataset.i);
		const num = () => Number(el.value);
		const s = draft.combat.skills[i];
		const h = draft.hunt, r = draft.recovery;
		switch (f) {
			case 'mode': draft.combat.mode = el.value; break;
			case 'attackMode': draft.combat.attackMode = el.value; draft.combat.basicAttack = el.value === 'hybrid'; break;
			case 'spam': draft.combat.spam = el.value; break;
			case 'on': s.on = el.checked; break;
			case 'use': s.use = el.value; break;
			case 'cond': s.cond = el.value; if (s.cond === 'mobs_ge' && !s.val) s.val = 3; if ((s.cond === 'thp_ge' || s.cond === 'thp_le' || s.cond === 'sp_ge' || s.cond === 'hp_le') && !s.val) s.val = 50; break;
			case 'val': s.val = num(); break;
			case 'every': s.every = num(); break;
			case 'huntMode': h.mode = el.value; break;
			case 'holdReach': h.holdReach = num(); break;
			case 'defend': h.defend = el.checked; break;
			case 'portalSafe': h.portalSafe = el.checked; break;
			case 'stopTime': draft.stop.timeOn = el.checked; break;
			case 'stopMinutes': draft.stop.minutes = num(); break;
			case 'stopLevelOn': draft.stop.levelOn = el.checked; break;
			case 'stopLevel': draft.stop.level = num(); break;
			case 'stopNoHeal': draft.stop.noHeal = el.checked; break;
			case 'stopThen': draft.stop.then = el.value; break;
			case 'deathToken': r.deathToken = el.checked; break;
			case 'lootMode': draft.loot.mode = el.value; break;
			case 'lootItem': {
				const map = currentMap();
				const set = new Set(draft.loot.items[map] || []);
				if (el.checked) set.add(Number(el.value)); else set.delete(Number(el.value));
				if (set.size) draft.loot.items[map] = [...set]; else delete draft.loot.items[map];
				break;
			}
			case 'lootSearch': renderTab(); return;
			case 'mob': {
				const map = currentMap();
				const set = new Set(h.mobs[map] || []);
				if (el.checked) set.add(Number(el.value)); else set.delete(Number(el.value));
				if (set.size) h.mobs[map] = [...set]; else delete h.mobs[map];
				mobsChanged();
				return;
			}
			case 'healKey': r.healKey = el.value.trim().toUpperCase(); break;
			case 'healItems': r.healItems = el.checked; break;
			case 'spItems': r.spItems = el.checked; break;
			case 'spKey': r.spKey = el.value.trim().toUpperCase(); break;
			case 'itemBuff': { const id = Number(el.value); r.itemBuffs = el.checked ? [...new Set([...r.itemBuffs, id])] : r.itemBuffs.filter((x) => x !== id); break; }
			case 'tpPref': r.tpPref = el.value; break;
			case 'healHp': r.healHp = num(); break;
			case 'healCd': r.healCd = num(); break;
			case 'healUntil': r.healUntil = num(); break;
			case 'critAction': r.critAction = el.value; break;
			case 'spLow': r.spLow = num(); break;
			case 'spResume': r.spResume = num(); break;
			case 'spMode': r.spMode = el.value; break;
			case 'critHp': r.critHp = num(); break;
			case 'critTeleport': r.critTeleport = el.checked; break;
			case 'idleTp': r.idleTp = el.checked; break;
			case 'idleTpSec': r.idleTpSec = num(); break;
			case 'stuckSec': r.stuckSec = num(); break;
			case 'maxFails': r.maxFails = num(); break;
			case 'restOn': r.restOn = el.checked; break;
			case 'restHp': r.restHp = num(); break;
			case 'restUntil': r.restUntil = num(); break;
			case 'restTeleport': r.restTeleport = el.checked; break;
			case 'toggleKey': draft.keys.toggle = el.value.trim(); dirty = true; renderFoot(engine.view()); return;
			case 'search': renderTab(); return;
			default: return;
		}
		dirty = true;
		if (['critAction', 'mode', 'attackMode', 'spam', 'use', 'cond', 'huntMode', 'mob', 'idleTp', 'healKey', 'spKey', 'itemBuff', 'stuckSec', 'lootMode', 'lootItem'].includes(f)) renderTab();
		renderFoot(engine.view());
	}

	// ---------------------------------------------------------------- data from the server
	// v1.8.0: one request at a time, and after no answer the Combat tab waits 5 s before asking again. (A request the
	// game refuses at once used to redraw the tab, which asked again at once: an endless loop that froze the game.)
	let learnedBusy = null, learnedFailedAt = 0;
	function refreshLearned(force) {
		if (learned && !force) return Promise.resolve();
		if (learnedBusy) return learnedBusy;
		learnedBusy = refreshLearnedNow().finally(() => { learnedBusy = null; });
		return learnedBusy;
	}
	async function refreshLearnedNow() {
		const m = await engine.learnedSkills();
		if (m) learned = m;
		else { learnedFailedAt = Date.now(); flash('No answer from the server script'); }
		if (learned && !draft.combat.skills.length && !draft.savedAt && !autoFilled.has(charId)) {
			autoFilled.add(charId);
			autoSetup();
		}
		renderTab();
	}
	async function refreshMobs() {
		const r = await engine.mapMonsters();
		if (r) { mapList = r; engine.setNames(r.list); }
		else flash('No answer from the server script');
		renderTab();
	}
	function currentMap() {
		try { return String(api.snapshot().map || '').toLowerCase().replace(/\.(gat|rsw|gnd)$/, ''); } catch { return ''; }
	}
	const autoFilled = new Set();
	// A new list entry with sensible defaults: Heal only when HP is low, area skills only with a crowd.
	function newEntry(id) {
		const c = catalog[id];
		const kind = skillKind(c);
		const e = { id, use: kind.natural, cond: 'always', val: 0, every: 0, on: true };
		if (c?.t === 'U' && kind.natural === 'self') { e.cond = 'hp_le'; e.val = 60; }
		return e;
	}
	// The detected job family: the server's answer, else the family most of the learned skills belong to.
	function currentFamily() {
		const j = engine.view().job;
		if (j && FAMILIES[j.family]) return j.family;
		if (!learned) return 'other';
		let best = 'other', most = 0;
		for (const [f, F] of Object.entries(FAMILIES)) {
			const n = [...learned.keys()].filter((id) => catalog[id] && F.re.test(catalog[id].a)).length;
			if (n > most) { most = n; best = f; }
		}
		return best;
	}
	// A starting setup from the skills the character has: the job family's setup when it has one, otherwise up to
	// three buffs and six attacks the mod can use.
	function autoSetup() {
		if (suggestJob(true)) return;
		genericSetup(true);
	}
	function genericSetup(quiet) {
		const ids = [...learned.keys()].filter((id) => catalog[id] && skillKind(catalog[id]).usable);
		const buffs = ids.filter((id) => skillKind(catalog[id]).natural === 'buff').slice(0, 3);
		const attacks = ids.filter((id) => catalog[id].t === 'A' && catalog[id].dmg).sort((a, b) => learned.get(b) - learned.get(a)).slice(0, 6);
		const list = [...buffs.map((id) => ({ id, use: 'buff' })), ...attacks.map((id) => ({ id, use: 'attack' }))]
			.map((x) => ({ ...x, cond: 'always', val: 0, every: 0, on: true }));
		if (!list.length) { if (!quiet) flash('No skills Huntcraft can use yet: it fights with basic attacks'); return false; }
		draft.combat.skills = list;
		if (quiet) dirty = true; else changed();
		flash(`${quiet ? 'Found' : 'Suggested'} ${list.length} skills to use — check them, then Save`);
		return true;
	}
	function suggestJob(quiet) {
		if (!learned) { refreshLearned(true).then(() => learned && suggestJob()); return false; }
		const F = FAMILIES[currentFamily()];
		if (!F || !F.setup.length) return quiet ? false : genericSetup(false);
		// At most two "self" skills (Heal, area attacks), four buffs and six attacks: twelve, the list's limit.
		const take = (use, cap) => F.setup.filter((e) => e[1] === use)
			.map(([a, u, cond = 'always', val = 0]) => ({ id: byAegis.get(a), use: u, cond, val, every: 0, on: true }))
			.filter((e) => e.id && learned.get(e.id) > 0 && skillKind(catalog[e.id]).usable)
			.filter((e, _, all) => !Object.entries(REPLACES).some(([n, old]) => catalog[e.id].a === old && all.some((o) => catalog[o.id].a === n)))
			.slice(0, cap);
		// Snap + Explosion Blaster (Inquisitor): only together, and then Skills only.
		const blaster = learned.get(byAegis.get('IQ_EXPOSION_BLASTER')) > 0;
		const list = [...take('self', 2), ...take('buff', 4), ...take('attack', 6)].filter((e) => blaster || !skillKind(catalog[e.id]).move);
		for (const s of list) if (catalog[s.id]?.t === 'S' && s.use === 'attack') s.use = 'self';
		if (!list.length) { if (quiet) return false; return genericSetup(false); }
		draft.combat.skills = list;
		const caster = list.some((e) => skillKind(catalog[e.id]).move) || (F === FAMILIES.mage && list.some((e) => e.use === 'attack'));
		if (caster) { draft.combat.attackMode = 'skills'; draft.combat.basicAttack = false; }
		if (quiet) dirty = true; else changed();
		flash(`${quiet ? 'Found' : 'Suggested'} ${list.length} skills${caster ? ', Skills only' : ''} — check them, then Save`);
		return true;
	}

	// ---------------------------------------------------------------- rendering
	function renderTab() {
		const v = engine.view();
		if (tab === 'combat') renderCombat(v);
		else if (tab === 'hunt') renderHunt();
		else if (tab === 'recovery') renderRecovery();
		else if (tab === 'loot') renderLoot();
		else if (tab === 'session') renderSession(v);
		else renderProfile(v);
	}

	function skillLabel(id) {
		const c = catalog[id];
		return c ? c.n : `Skill ${id}`;
	}

	function renderCombat(v) {
		const c = draft.combat;
		const rows = c.skills.map((s, i) => {
			const cat = catalog[s.id];
			const kind = skillKind(cat);
			const lv = learned?.get(s.id) || 0;
			const serverCast = cat?.t === 'U';
			const st = v.skillStatus?.[i]?.id === s.id ? v.skillStatus[i] : {};
			const notes = [];
			if (!kind.usable) notes.push(`<span class="warn">${esc(kind.note)}</span>`);
			else if (kind.note) notes.push(`<span class="muted">${esc(kind.note)}</span>`);
			if (learned && !lv) notes.push('<span class="warn">not learned</span>');
			if (st.notLearned) notes.push('<span class="warn">not found in your Skill window</span>');
			const need = [cat?.w ? (cat.w.length >= 15 ? 'a weapon' : cat.w.map((w) => WEAPON_NAMES[w]).join(' / ')) : '', cat?.am ? cat.am.map((a) => AMMO_NAMES[a]).join(' / ') : ''].filter(Boolean).join(' + ');
			if (need) notes.push(`<span class="muted">needs ${esc(need)}</span>`);
			if (COSTS[cat?.a]) notes.push(`<span class="muted">${esc(COSTS[cat.a])}</span>`);
			const condVal = ['thp_ge', 'thp_le', 'sp_ge', 'hp_le', 'mobs_ge'].includes(s.cond)
				? `<input type="number" min="0" max="100" data-f="val" data-i="${i}" value="${s.val}" title="${s.cond === 'mobs_ge' ? 'monsters' : '%'}">` : '';
			return `<tr class="sk">
				<td class="n"><input type="checkbox" data-f="on" data-i="${i}" ${s.on ? 'checked' : ''} title="Use this skill"></td>
				<td class="name"><div class="nm">${icon(s.id)}<div>${serverCast ? '<span class="k srv" title="Cast on you by the server when it runs out">★</span>' : ''}<b>${esc(skillLabel(s.id))}</b>${lv ? ` <span class="muted">Lv ${lv}</span>` : ''}${notes.length ? `<br>${notes.join(' · ')}` : ''}<span class="sst" data-i="${i}"></span></div></div></td>
				<td>${kind.move ? 'Jump to monsters' : `<select data-f="use" data-i="${i}">
					<option value="attack" ${s.use === 'attack' ? 'selected' : ''}>On target</option>
					<option value="self" ${s.use === 'self' ? 'selected' : ''}>Self, in a fight</option>
					<option value="buff" ${s.use === 'buff' ? 'selected' : ''}>Keep buff up</option>
				</select>`}</td>
				<td><select data-f="cond" data-i="${i}">
					<option value="always" ${s.cond === 'always' ? 'selected' : ''}>Always</option>
					<option value="thp_ge" ${s.cond === 'thp_ge' ? 'selected' : ''}>Target HP ≥</option>
					<option value="thp_le" ${s.cond === 'thp_le' ? 'selected' : ''}>Target HP ≤</option>
					<option value="sp_ge" ${s.cond === 'sp_ge' ? 'selected' : ''}>My SP ≥</option>
					<option value="hp_le" ${s.cond === 'hp_le' ? 'selected' : ''}>My HP ≤</option>
					<option value="mobs_ge" ${s.cond === 'mobs_ge' ? 'selected' : ''}>Monsters near ≥</option>
				</select>${condVal}</td>
				<td><input type="number" min="0" max="600" step="0.5" data-f="every" data-i="${i}" value="${s.every}" title="Wait at least this many seconds between uses (0: as soon as the game allows)" style="width:40px"></td>
				<td style="white-space:nowrap"><button class="mini" data-act="up" data-i="${i}" title="Earlier">▲</button><button class="mini" data-act="down" data-i="${i}" title="Later">▼</button><button class="mini x" data-act="del" data-i="${i}" title="Remove">✕</button></td>
			</tr>`;
		}).join('');

		const chips = [];
		const fam = currentFamily();
		const F = FAMILIES[fam];
		const famRe = F ? F.re : /^$/;
		const job = v.job;
		const jobLine = job && job.name ? `${esc(job.name)}${F && F.name !== job.name ? ` · ${esc(F.name)} family` : ''}` : F ? `${esc(F.name)} family` : '';
		const suggestLabel = F && F.setup.length ? `Suggest ${esc(F.name)} setup` : 'Suggest a setup';
		if (learned) {
			const ids = [...learned.keys()].filter((id) => catalog[id] && catalog[id].t !== 'P' && !c.skills.some((s) => s.id === id));
			ids.sort((a, b) => (skillKind(catalog[b]).usable - skillKind(catalog[a]).usable) || (famRe.test(catalog[b].a) - famRe.test(catalog[a].a)) || catalog[a].n.localeCompare(catalog[b].n));
			for (const id of ids) {
				const kind = skillKind(catalog[id]);
				chips.push(`<button class="skchip" data-act="add" data-id="${id}" ${kind.usable ? `title="Add ${esc(catalog[id].n)}"` : `disabled title="${esc(kind.note)}"`}>${icon(id)}<span>${esc(catalog[id].n)}<small>Lv ${learned.get(id)}${kind.usable ? '' : ` · ${kind.why || 'not supported yet'}`}</small></span></button>`);
			}
		}
		pane('combat').innerHTML = `
			<h4>How to attack</h4>
			<div class="cards" style="grid-template-columns:1fr 1fr 1fr">
				<label class="card"><input type="radio" name="am" data-f="attackMode" value="hybrid" ${c.attackMode === 'hybrid' ? 'checked' : ''} hidden><b>⚔ Skills + basic attacks</b>
					<span class="muted">Skills when ready, basic attacks in between. For fighters and archers.</span></label>
				<label class="card"><input type="radio" name="am" data-f="attackMode" value="skills" ${c.attackMode === 'skills' ? 'checked' : ''} hidden><b>✨ Skills only</b>
					<span class="muted">Skills pressed again and again until the game takes them: never a basic attack, never walking up to hit. For Mages and other casters.</span></label>
				<label class="card"><input type="radio" name="am" data-f="attackMode" value="basic" ${c.attackMode === 'basic' ? 'checked' : ''} hidden><b>🗡 Basic attacks only</b>
					<span class="muted">Attack skills are not used (buffs and Heal still are).</span></label>
			</div>
			<h4>Rotation</h4>
			<div class="row"><label><input type="radio" name="mode" data-f="mode" value="priority" ${c.mode === 'priority' ? 'checked' : ''}> Priority</label>
				<span class="muted">cast the first skill in the list that is ready</span></div>
			<div class="row"><label><input type="radio" name="mode" data-f="mode" value="sequence" ${c.mode === 'sequence' ? 'checked' : ''}> Sequence</label>
				<span class="muted">in list order: the next skill is pressed until it goes off; one that can't be used right now (SP, its condition, weapon) is passed over this round</span></div>
			<div class="row">Spam skills <select data-f="spam"><option value="target" ${c.spam !== 'always' ? 'selected' : ''}>while attacking a monster</option><option value="always" ${c.spam === 'always' ? 'selected' : ''}>all the time, even with no monster around</option></select></div>
			${c.spam === 'always' ? '<div class="muted">With no monster around, your ground and self attack skills (Storm Gust, Magnum Break…) keep going where you stand, and the hunt does not teleport away: for staying in one spot (Hold mode). Targeted skills still wait for a monster.</div>' : ''}
			${c.attackMode === 'skills' ? '<div class="muted">Skills only: it targets a monster only when a skill can be cast, keeps that target while waiting for cooldowns or SP, and sits down to recover SP when no skill can be paid for.</div>' : ''}
			<h4>Skills (top = highest priority)</h4>
			${c.skills.length ? `<table><tr><th></th><th>Skill</th><th>Use</th><th>When</th><th title="Minimum seconds between uses">Every</th><th></th></tr>${rows}</table>` : `<div class="muted">No skills yet: click one of your skills below, or press "${suggestLabel}". With no skills Huntcraft fights with basic attacks.</div>`}
			<h4>Your skills</h4>
			<div class="row">${jobLine ? `<b class="job">${jobLine}</b>` : ''}<span class="muted">Found on this character. Click one to add it to the list above.</span>
				<button class="mini" data-act="reloadSkills" title="Read your skills again">↻</button>
				<button class="b gold" data-act="suggest" style="margin-left:auto">${suggestLabel}</button></div>
			${learned ? (chips.length ? `<div class="skgrid">${chips.join('')}</div>` : '<div class="muted">Every skill you have is already in the list.</div>') : learnedFailedAt ? '<div class="warn">No answer from the server script: is Huntcraft switched on, and did you press Apply &amp; restart after updating? Trying again every few seconds.</div>' : '<div class="muted">Reading your skills…</div>'}
			<div class="muted" style="margin-top:6px">Skills are cast from your Skill window, at the level set there, so your hotbar stays as it is.
			Ground skills and traps are placed on the monster you fight (Safety Wall, Pneuma, Sanctuary, Volcano and the like where you stand). Toggles (Maximize Power, Auto Guard, stances…) are switched on whenever they are off. Support skills marked ★ are cast on you by the server: buffs when they run out, Heal and Aid Potion when you are hurt, Cure and Detoxify when there is something to cure. With Skills only, Snap jumps to the next monster. Skills that hide you, leave the map or need another player are not used.</div>`;
		paintIcons(pane('combat'));
		paintStatus(v);
		if (!learned && Date.now() - learnedFailedAt > 5000) refreshLearned(false);
	}

	// Live, per skill: why it is skipped (gear), when it last went off, or why the last try failed.
	function paintStatus(v) {
		const ago = (ts) => { const sec = Math.round((Date.now() - ts) / 1000); return sec < 60 ? `${sec}s ago` : `${Math.round(sec / 60)} min ago`; };
		for (const el of pane('combat').querySelectorAll('.sst[data-i]')) {
			// Status belongs to the running list: only shown on the row holding the same skill (the list may have changed).
			const i = Number(el.dataset.i);
			const raw = v.skillStatus?.[i];
			const st = raw && raw.id === draft.combat.skills[i]?.id ? raw : {};
			let text = '', cls = '';
			if (st.gear) { text = `skipped: ${st.gear}`; cls = 'bad'; }
			else if (!v.running) text = '';
			else if (st.buff) { text = `buff ${st.buff}`; cls = /waiting/.test(st.buff) ? 'bad' : 'ok'; }
			else if (st.lastFail && st.fails) { text = `last try did not go off (${st.lastFail})${st.fails > 1 ? ` ×${st.fails}` : ''}`; cls = 'bad'; }
			else if (st.lastOk) { text = `went off ${ago(st.lastOk)}`; cls = 'ok'; }
			el.textContent = text;
			el.className = `sst ${cls}`;
		}
	}

	function renderHunt() {
		const h = draft.hunt;
		const map = currentMap();
		const picked = new Set(h.mobs[map] || []);
		const q = (body.querySelector('[data-f="search"]')?.value || '').toLowerCase();
		const list = mapList && mapList.map === map ? mapList.list : null;
		const never = new Set(h.never.map((n) => n.id));
		const mobRows = list ? list.filter((m) => !q || m.name.toLowerCase().includes(q)).map((m) => never.has(m.cls) ? `<label class="never"><input type="checkbox" disabled><span class="lv">Lv ${m.level}</span><span class="nme">${esc(m.name)}</span><button class="mini" data-act="unnever" data-id="${m.cls}" title="Hunt it again">↩</button></label>` : `<label><input type="checkbox" data-f="mob" value="${m.cls}" ${picked.has(m.cls) ? 'checked' : ''}><span class="lv">Lv ${m.level}</span><span>${esc(m.name)} <span class="muted">×${m.count}</span></span><button class="mini x" data-act="never" data-id="${m.cls}" data-name="${esc(m.name)}" title="Never hunt it, on any map">🚫</button></label>`).join('') : '';
		const extra = [...picked].filter((id) => !list || !list.some((m) => m.cls === id));
		pane('hunt').innerHTML = `
			<h4>How to hunt</h4>
			<div class="cards">
				<label class="card"><input type="radio" name="hm" data-f="huntMode" value="roam" ${h.mode === 'roam' ? 'checked' : ''} hidden><b>🗺 Roam the map</b>
					<span class="muted">Keep walking the whole map toward the parts not visited lately, away from warps, and fight what you find. Teleports when nothing turns up (Recovery tab).</span></label>
				<label class="card"><input type="radio" name="hm" data-f="huntMode" value="hold" ${h.mode === 'hold' ? 'checked' : ''} hidden><b>📍 Hold position</b>
					<span class="muted">Stay where you pressed Start and fight only within <input type="number" min="1" max="9" data-f="holdReach" value="${h.holdReach}" style="width:44px"> cells, then step back.</span></label>
			</div>
			<div class="row"><label><input type="checkbox" data-f="defend" ${h.defend ? 'checked' : ''}> Defend against attackers</label><span class="muted">fight back even if the monster is not ticked</span></div>
			<div class="row"><label><input type="checkbox" data-f="portalSafe" ${h.portalSafe ? 'checked' : ''}> Keep away from warp portals</label><span class="muted">monsters within 6 cells of a warp are left alone; within 5 cells yourself, it steps away (and teleports only if it can't get clear)</span></div>
			<h4>Monsters on ${esc(map || 'this map')}</h4>
			<div class="row"><button class="b primary" data-act="reloadMobs">${list ? '↻ Refresh list' : 'Load monsters on this map'}</button>
				<button class="b" data-act="allMobs" ${picked.size ? '' : 'disabled'}>All monsters</button>
				<input type="text" data-f="search" placeholder="Search…" style="width:110px" value="${esc(q)}"></div>
			<div class="row">${picked.size ? `<b>${picked.size} ticked</b> <span class="muted">— only these are hunted here (applied at once, remembered for this map)</span>` : '<b>All monsters</b> <span class="muted">— tick some to hunt only those on this map (other maps keep their own list)</span>'}</div>
			${list ? `<div class="mobs">${mobRows || '<div class="muted">No monsters match.</div>'}</div>` : '<div class="muted">The list comes from the server: every kind of monster alive on this map right now.</div>'}
			${extra.length ? `<div class="muted">Also ticked (none alive right now): ${extra.map((id) => `#${id}`).join(', ')}</div>` : ''}
			<h4>Never hunt, on every map</h4>
			<div class="row chips">${h.never.map((n) => `<button class="chip" data-act="unnever" data-id="${n.id}" title="Click to hunt it again">🚫 ${esc(n.name)} ✕</button>`).join('')}
				${PLANTS.every(([id]) => never.has(id)) ? '' : '<button class="chip ask" data-act="plants">🌿 Add plants &amp; mushrooms</button>'}</div>
			<div class="muted">Press 🚫 next to a monster above to add it. These are left alone even when they attack you. Area skills can still hit them.</div>`;
		const s = body.querySelector('[data-f="search"]');
		if (s && q) { s.focus(); s.setSelectionRange(q.length, q.length); }
		if (!list && !refreshMobs.started) { refreshMobs.started = true; refreshMobs().finally(() => { refreshMobs.started = false; }); }
	}

	// ---------------------------------------------------------------- loot
	let dropMap = '';
	async function refreshDrops(again) {
		const map = currentMap();
		if (again || !mapList || mapList.map !== map) await refreshMobs();
		if (!mapList || mapList.map !== map) return;
		const ok = await engine.loadDrops(mapList.list.map((m) => m.cls), again);
		if (!ok) flash('No answer from the server script');
		else dropMap = map;
		renderTab();
	}
	function lootList() {
		if (!mapList || dropMap !== currentMap()) return null;
		const items = new Map();
		for (const m of mapList.list) {
			for (const d of engine.dropsFor(m.cls) || []) {
				const it = items.get(d.id) || { id: d.id, name: d.name || `Item ${d.id}`, rate: 0, mobs: [] };
				it.rate = Math.max(it.rate, d.rate);
				if (!it.mobs.includes(m.name)) it.mobs.push(m.name);
				items.set(d.id, it);
			}
		}
		return [...items.values()].sort((a, b) => a.name.localeCompare(b.name));
	}
	const time = (s) => (s >= 3600 ? `${Math.floor(s / 3600)}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}` : String(Math.floor(s / 60))) + `:${String(s % 60).padStart(2, '0')}`;
	const short = (n) => (n >= 1e9 ? `${(n / 1e9).toFixed(2)}B` : n >= 1e6 ? `${(n / 1e6).toFixed(2)}M` : n >= 1e4 ? `${(n / 1e3).toFixed(1)}K` : Math.round(n).toLocaleString('en-US'));
	function sessionHtml(v) {
		const s = v.session;
		if (!s) return '<div class="muted">Start a hunt: its time, kills, EXP and loot are counted here.</div>';
		const rate = (n) => (s.secs < 60 ? 'per hour: soon' : `${short(n * 3600 / s.secs)} per hour`);
		const tile = (big, name, sub) => `<div class="tile"><small>${name}</small><b>${big}</b><small>${sub}</small></div>`;
		const lv = (a, b) => (b > a ? `Lv ${a} → ${b}` : `Lv ${b || '…'}`);
		const items = s.items.slice(0, 24);
		return `<div class="tiles">${tile(time(s.secs), 'Time', v.running ? 'hunting' : 'finished')}${tile(short(s.kills), 'Kills', rate(s.kills))}${tile(short(s.base), 'Base EXP', rate(s.base))}${tile(short(s.job), 'Job EXP', rate(s.job))}</div>
			<div class="row muted">Base ${lv(s.baseLv0, s.baseLv)} · Job ${lv(s.jobLv0, s.jobLv)} · Deaths: ${s.deaths}</div>
			<div class="row chips">${items.map((x) => `<span class="chip">${esc(api.items?.get?.(x.id)?.name || engine.itemName(x.id) || `Item ${x.id}`)} ×${x.n}</span>`).join('') || '<span class="muted">No items gained yet.</span>'}${s.items.length > 24 ? `<span class="muted">and ${s.items.length - 24} more kinds</span>` : ''}</div>`;
	}
	function renderSession(v) {
		const s = draft.stop;
		pane('session').innerHTML = `
			<h4>${v.session && !v.running ? 'Last hunt' : 'This hunt'}</h4>
			<div class="sess">${sessionHtml(v)}</div>
			<h4>Stop the hunt when</h4>
			<div class="row"><label><input type="checkbox" data-f="stopTime" ${s.timeOn ? 'checked' : ''}> it has run for</label> <input type="number" min="1" max="1440" data-f="stopMinutes" value="${s.minutes}"> minutes</div>
			<div class="row"><label><input type="checkbox" data-f="stopLevelOn" ${s.levelOn ? 'checked' : ''}> you reach base level</label> <input type="number" min="2" max="999" data-f="stopLevel" value="${s.level}"></div>
			<div class="row"><label><input type="checkbox" data-f="stopNoHeal" ${s.noHeal ? 'checked' : ''}> your bag has no healing items left</label></div>
			<div class="row">Then <select data-f="stopThen"><option value="stay" ${s.then !== 'save' ? 'selected' : ''}>stay where you are</option><option value="save" ${s.then === 'save' ? 'selected' : ''}>return to your save point</option></select></div>
			<div class="muted">All off: the hunt goes on until you stop it. Returning uses Teleport Lv 2 (10 SP) or one Butterfly Wing from your bag.</div>`;
	}

	function renderLoot() {
		const l = draft.loot;
		const map = currentMap();
		const picked = new Set(l.items[map] || []);
		const q = (body.querySelector('[data-f="lootSearch"]')?.value || '').toLowerCase();
		const list = lootList();
		const pct = (r) => (r >= 10000 ? '100%' : r >= 100 ? `${Math.round(r / 10) / 10}%` : `${r / 100}%`);
		const rows = list ? list.filter((it) => !q || it.name.toLowerCase().includes(q) || it.mobs.some((n) => n.toLowerCase().includes(q)))
			.map((it) => `<label title="Dropped by ${esc(it.mobs.join(', '))}"><input type="checkbox" data-f="lootItem" value="${it.id}" ${picked.has(it.id) ? 'checked' : ''} ${l.mode === 'ticked' ? '' : 'disabled'}><span class="lv">${pct(it.rate)}</span><span>${esc(it.name)} <span class="muted">${esc(it.mobs.slice(0, 2).join(', '))}${it.mobs.length > 2 ? '…' : ''}</span></span></label>`).join('') : '';
		const card = (v, icon, title, text) => `<label class="card"><input type="radio" name="lm" data-f="lootMode" value="${v}" ${l.mode === v ? 'checked' : ''} hidden><b>${icon} ${title}</b><span class="muted">${text}</span></label>`;
		pane('loot').innerHTML = `
			<h4>What to pick up</h4>
			<div class="cards" style="grid-template-columns:1fr 1fr 1fr">
				${card('off', '🚫', 'Nothing', 'Leave the loot alone (your own @autoloot still works as you set it).')}
				${card('ticked', '✔', 'Ticked items', 'Only the items you tick below, on this map.')}
				${card('all', '💰', 'Everything', 'Every drop of the monsters you kill.')}
			</div>
			<div class="muted">${l.mode === 'ticked' ? 'The first 10 ticked items go on your @alootid list while the hunt runs (if your account may use @alootid), and the list is cleared again when it stops. ' : ''}${l.mode !== 'off' ? 'Anything you want that still lies where a monster died is walked to and picked up with the game\'s own pick-up button, unless something is hitting you.' : ''}</div>
			<h4>Drops on ${esc(map || 'this map')}</h4>
			<div class="row"><button class="b primary" data-act="loadDrops">${list ? '↻ Refresh drops' : 'Load drops on this map'}</button>
				<button class="b" data-act="lootNone" ${picked.size ? '' : 'disabled'}>Untick all</button>
				<input type="text" data-f="lootSearch" placeholder="Search item or monster…" style="width:150px" value="${esc(q)}"></div>
			<div class="row">${l.mode === 'ticked' ? (picked.size ? `<b>${picked.size} ticked</b> <span class="muted">— remembered for this map${picked.size > 10 ? '; the first 10 are autolooted, the rest picked up by walking over' : ''}</span>` : '<b>Nothing ticked</b> <span class="muted">— tick the items you want</span>') : l.mode === 'all' ? '<b>Everything</b> <span class="muted">— the list is for reference</span>' : '<b>Looting is off</b>'}</div>
			${list ? `<div class="mobs">${rows || '<div class="muted">No items match.</div>'}</div>` : '<div class="muted">The list comes from the server: what every monster alive on this map can drop, with its drop rate.</div>'}`;
		const sb = body.querySelector('[data-f="lootSearch"]');
		if (sb && q) { sb.focus(); sb.setSelectionRange(q.length, q.length); }
		if (!list && !refreshDrops.started) { refreshDrops.started = true; refreshDrops().finally(() => { refreshDrops.started = false; }); }
	}

	let potsAsked = false;
	function renderRecovery() {
		const r = draft.recovery;
		const v = engine.view();
		const tp = v.tpInfo;
		const rowKeys = [];
		const healNote = !r.healKey ? '' : slotForKey(r.healKey) !== null
			? (rowKeys.includes(r.healKey) ? ' <span class="warn">this key is on the skill row</span>' : ' <span class="ok">hotbar key</span>')
			: ' <span class="muted">sent as a key press (a key you bound yourself)</span>';
		const chip = (yes, text) => `<span class="chip ${yes ? 'yes' : 'no'}">${yes ? '✔' : '✕'} ${esc(text)}</span>`;
		const pots = v.potions || { hp: [], sp: [], all: [] };
		const all = pots.all || [];
		// v1.8.0: what each bag item is used for, by the window's own (unsaved) settings; click to skip one.
		const kindOf = (p) => (p.k === 'u' ? r.itemKinds[p.id] || '' : p.k);
		const itemChip = (p) => {
			const off = r.skipItems.includes(p.id);
			return `<button class="chip ${off ? 'off' : 'yes'}" data-act="potSkip" data-id="${p.id}" title="${off ? 'Skipped: click to use it again' : 'Click to skip this item'}">${off ? '✕' : '✔'} ${esc(p.name || 'item ' + p.id)} ×${p.amt}</button>`;
		};
		const bagChips = (want, none) => {
			const list = all.filter((p) => { const k = kindOf(p); return k === want || k === 'b'; });
			return list.length ? list.map(itemChip).join('') : chip(false, none);
		};
		const unknown = all.filter((p) => p.k === 'u');
		const unknownChips = unknown.map((p) => { const k = r.itemKinds[p.id] || ''; return `<button class="chip ${k ? 'yes' : 'ask'}" data-act="potKind" data-id="${p.id}" title="Click: for HP, for SP, or not used">${esc(p.name || 'item ' + p.id)} ×${p.amt}: ${k === 'h' ? 'for HP' : k === 's' ? 'for SP' : 'not used'}</button>`; }).join('');
		const healLearned = learned?.get(28) || 0;
		const healChip = healLearned ? `<button class="chip ${r.healSkill ? 'yes' : 'off'}" data-act="healSkill" title="${r.healSkill ? 'Click to stop using Heal for healing' : 'Click to use Heal again'}">${r.healSkill ? '✔' : '✕'} Heal Lv ${healLearned}</button>` : '';
		const ib = v.itemBuffs || [];
		if (!renderRecovery.ibAsked) { renderRecovery.ibAsked = true; engine.refreshItemBuffs().then(() => { if (tab === 'recovery') renderTab(); }); }
		const ibRows = ib.length ? ib.map((x) => `<label class="chip ${r.itemBuffs.includes(x.id) ? 'yes' : ''}"><input type="checkbox" data-f="itemBuff" value="${x.id}" ${r.itemBuffs.includes(x.id) ? 'checked' : ''}> ${esc(x.name || 'item ' + x.id)} ×${x.amt}${x.left > 0 ? ` <span class="muted">(on you, ${Math.ceil(x.left / 60000)} min)</span>` : ''}</label>`).join('')
			: chip(false, 'no stat foods or ASPD/ATK potions in your bag');
		if (!potsAsked) { potsAsked = true; engine.refreshPotions().then(() => { if (tab === 'recovery') renderTab(); }); }
		const tpLine = !tp ? '<span class="muted">Checking what you can teleport with…</span>'
			: `<div class="chips">${chip(tp.skill > 0, `Teleport skill${tp.skill > 0 ? ` Lv ${tp.skill}` : ''}`)}${chip(tp.infinite, 'Infinite Flywing')}${chip(tp.wings > 0, `Fly Wings ×${tp.wings}`)}</div>
				${tp.blocked ? '<div class="warn">This map does not allow teleporting.</div>' : tp.skill > 0 || tp.infinite || tp.wings > 0 ? '' : '<div class="warn">Nothing to teleport with: the hunt keeps roaming instead.</div>'}`;
		if (!tp) engine.refreshTpInfo().then((x) => { if (x && tab === 'recovery') renderTab(); });
		pane('recovery').innerHTML = `
			<h4>Healing</h4>
			<div class="row">When HP ≤ <input type="number" min="1" max="99" data-f="healHp" value="${r.healHp}">%, heal until HP ≥ <input type="number" min="5" max="100" data-f="healUntil" value="${r.healUntil}">% with what you have:</div>
			<div class="row"><div class="chips">${healChip}${bagChips('h', 'no healing items in your bag')}</div><button class="mini" data-act="potCheck" title="Check the bag again">↻</button></div>
			<div class="muted">Click an item (or Heal) to skip it; click again to use it.</div>
			${unknown.length ? `<div class="row">Other healing items in your bag: <div class="chips">${unknownChips}</div></div><div class="muted">Huntcraft doesn't know these. Click one to use it for HP, click again for SP.</div>` : ''}
			<div class="row"><label><input type="checkbox" data-f="healItems" ${r.healItems ? 'checked' : ''}> Use healing items from your bag</label>
				<span class="muted">(Heal first when you have it; then the item you carry most of)</span></div>
			<div class="row">Otherwise press key <input type="text" data-f="healKey" value="${esc(r.healKey)}" placeholder="off" style="width:44px" title="Only needed for something Huntcraft does not find by itself">${healNote}</div>
			<h4>Low SP</h4>
			<div class="row"><div class="chips">${bagChips('s', 'no SP items in your bag')}</div></div>
			<div class="row"><label><input type="checkbox" data-f="spItems" ${r.spItems ? 'checked' : ''}> Drink SP items from your bag at SP ≤ the value below, until SP ≥ the resume value</label></div>
			<div class="row">Otherwise press key <input type="text" data-f="spKey" value="${esc(r.spKey)}" placeholder="off" style="width:44px" title="For an SP item Huntcraft doesn't use by itself"></div>
			<div class="row">At SP ≤ <input type="number" min="0" max="95" data-f="spLow" value="${r.spLow}">%
				<select data-f="spMode"><option value="basic" ${r.spMode === 'basic' ? 'selected' : ''}>keep fighting with basic attacks</option><option value="pause" ${r.spMode === 'pause' ? 'selected' : ''}>pause combat</option></select>
				until SP ≥ <input type="number" min="1" max="100" data-f="spResume" value="${r.spResume}">%</div>
			${draft.combat.attackMode === 'skills' ? '<div class="muted">You attack with skills only (Combat tab), so at low SP, or when no attack skill can be paid for, it sits down to recover instead.</div>' : ''}
			<h4>Item buffs</h4>
			<div class="row"><div class="chips">${ibRows}</div><button class="mini" data-act="ibCheck" title="Check the bag again">↻</button></div>
			<div class="muted">Tick the stat foods and potions (Concentration, Awakening, Berserk…) to keep up: each is used when its effect has run out.</div>
			<h4>Weight</h4>
			<div class="muted">At 80% weight it stops picking up loot; at 90% the game blocks attacks and skills, so the hunt stops and says why.</div>
			<h4>Teleport</h4>
			<div class="row">${tpLine}<button class="mini" data-act="tpCheck" title="Check again">↻</button></div>
			<div class="row">Use first <select data-f="tpPref"><option value="infinite" ${r.tpPref === 'infinite' ? 'selected' : ''}>an Infinite Flywing</option><option value="wing" ${r.tpPref === 'wing' ? 'selected' : ''}>Fly Wings</option><option value="skill" ${r.tpPref === 'skill' ? 'selected' : ''}>the Teleport skill (10 SP)</option></select>
				<span class="muted">When that runs out, the others are used.</span></div>
			<div class="row"><label><input type="checkbox" data-f="idleTp" ${r.idleTp ? 'checked' : ''}> Teleport when nothing is found for</label>
				<input type="number" min="1" max="120" data-f="idleTpSec" value="${r.idleTpSec}"> s</div>
			<div class="muted">Teleporting yourself is fine too: the hunt follows you and carries on from where you land.</div>
			<h4>Rest</h4>
			<div class="row"><label><input type="checkbox" data-f="restOn" ${r.restOn ? 'checked' : ''}> Sit down to recover when HP ≤</label>
				<input type="number" min="1" max="95" data-f="restHp" value="${r.restHp}">%, stand up at <input type="number" min="10" max="100" data-f="restUntil" value="${r.restUntil}">%</div>
			<div class="row"><label><input type="checkbox" data-f="restTeleport" ${r.restTeleport ? 'checked' : ''}> Teleport away first if monsters are close</label></div>
			<div class="muted">It only sits when nothing is hitting you, and stands up to fight back if something does. With "pause combat" for low SP it also sits while SP comes back.</div>
			<h4>Danger</h4>
			<div class="row">When HP ≤ <input type="number" min="0" max="90" data-f="critHp" value="${r.critHp}">%
				<select data-f="critAction"><option value="escape" ${r.critAction !== 'stop' ? 'selected' : ''}>teleport away, then rest (keep hunting)</option><option value="stop" ${r.critAction === 'stop' ? 'selected' : ''}>stop hunting</option></select> <span class="muted">(0: never)</span></div>
			${r.critAction === 'stop' ? `<div class="row"><label><input type="checkbox" data-f="critTeleport" ${r.critTeleport ? 'checked' : ''}> Teleport away before stopping</label></div>` : '<div class="muted">With nothing to teleport with, it keeps fighting and healing instead.</div>'}
			<h4>When you die</h4>
			<div class="row"><label><input type="checkbox" data-f="deathToken" ${r.deathToken ? 'checked' : ''}> Use a Token of Siegfried if you carry one</label>
				${engine.view().tpInfo ? `<span class="chip ${engine.view().tpInfo.tokens > 0 ? 'yes' : 'no'}">${engine.view().tpInfo.tokens > 0 ? '✔' : '✕'} Tokens ×${engine.view().tpInfo.tokens}</span>` : ''}</div>
			<div class="muted">With a Token you get up where you fell (full HP and SP), the hunt teleports away and carries on. Without one it returns you to your save point, sits you down and stops, saying why.</div>
			<h4>When a monster can't be reached</h4>
			<div class="row">Give up on a monster after <input type="number" min="1" max="30" data-f="stuckSec" value="${r.stuckSec}"> s of no hits and no steps toward it</div>
			<div class="muted">It is then left alone for 20 s and the hunt picks another one. Under 3 s can give up on monsters you are still walking to.</div>
			<div class="row">If it has to give up <input type="number" min="2" max="50" data-f="maxFails" value="${r.maxFails}"> times within a minute, ${r.idleTp ? '<b>teleport</b>' : '<b>stop</b>'}</div>
			<div class="muted">Giving up that often means this spot is bad (walls, cliffs, monsters out of reach), so it leaves${r.idleTp ? ' for a random spot on the map' : ' (turn on teleporting above to keep hunting instead)'}.</div>
			<div class="muted">And if you are "fighting" but neither hit anything nor take a step for ${Math.max(5, r.stuckSec + 2)} s, the hunt counts you as stuck and ${r.idleTp ? 'teleports' : 'walks on'}.</div>`;
	}

	function renderProfile(v) {
		const idx = readIndex();
		const others = Object.entries(idx).filter(([id]) => String(id) !== String(charId));
		const keyCode = draft.keys.toggle;
		pane('profile').innerHTML = `
			<h4>This character</h4>
			<div class="row"><b>${esc(charName || 'Unknown character')}</b> <span class="muted">${draft.savedAt ? `saved ${new Date(draft.savedAt).toLocaleString()}` : 'not saved yet'}</span></div>
			<div class="muted">Settings are kept per character; monster choices per map. ${dirty ? '<span class="warn">You have unsaved changes.</span>' : ''}</div>
			<h4>Start / stop key</h4>
			<div class="row"><input type="text" data-f="toggleKey" value="${esc(keyCode)}" style="width:90px" title="A keyboard key code, such as Quote or KeyH">
				<button class="b" data-act="captureKey">Press a key…</button><span class="muted">works when you are not typing in chat</span></div>
			<h4>Window size</h4>
			<div class="pills">${Object.keys(SIZES.window).map((k) => `<button class="pill ${sizeOf('window') === k ? 'on' : ''}" data-act="size" data-k="window" data-v="${k}">${SIZE_NAMES[k]}</button>`).join('')}</div>
			<h4>Text size</h4>
			<div class="pills">${Object.keys(SIZES.text).map((k) => `<button class="pill ${sizeOf('text') === k ? 'on' : ''}" data-act="size" data-k="text" data-v="${k}">${SIZE_NAMES[k]}</button>`).join('')}</div>
			<h4>Copy settings</h4>
			<div class="row">${others.length ? `<select data-f="copyFrom">${others.map(([id, o]) => `<option value="${esc(id)}">${esc(o.name || `#${id}`)}</option>`).join('')}</select><button class="b" data-act="copyFrom">Copy from this character</button>` : '<span class="muted">No other character has saved settings yet.</span>'}</div>
			<div class="row"><button class="b danger" data-act="reset">Reset to defaults</button><button class="b" data-act="resetBadge">Put the badge back by RODEX</button></div>
			<h4>Something not working?</h4>
			<div class="row"><button class="b" data-act="diag">Copy diagnostics</button><span class="muted">copies what Huntcraft saw on its last skill tries; paste it in your report</span></div>
			<h4>About</h4>
			<div class="muted">Huntcraft v${VERSION} · server script: ${v.serverOk === true ? `answering (${esc(v.era)})` : v.serverOk === false ? '<span class="warn">not answering — enable the mod and restart the server</span>' : 'not asked yet'}</div>
			<div class="muted">Huntcraft casts from your Skill window and uses the game's own attack. The server still checks cooldowns, SP, range and delays.</div>`;
	}

	function renderFoot(v) {
		const dot = body.querySelector('.foot .dot');
		const st = body.querySelector('.foot .stt');
		if (!dot || !st) return;
		dot.classList.toggle('on', v.running);
		st.textContent = flashText || `${v.state}${v.reason ? ` — ${v.reason}` : ''}${dirty ? ' · unsaved changes' : ''}`;
		body.querySelector('[data-act="stop"]').disabled = !v.running;
		const hd = body.querySelector('.head .dot'), hs = body.querySelector('.head .headst');
		if (hd && hs) { hd.classList.toggle('on', v.running); hs.textContent = v.running ? v.state : 'Stopped'; }
	}

	// ---------------------------------------------------------------- HUD (movable status panel)
	const hudHost = document.createElement('div');
	hudHost.id = 'huntcraft-hud';
	const hud = hudHost.attachShadow({ mode: 'open' });
	hud.innerHTML = `<style>${HUD_CSS}</style><div class="hud"><div class="grip"></div><div class="txt"><b>Huntcraft</b><span>Stopped</span></div><button class="go">Start</button><button class="gear" title="Huntcraft settings">⚙</button></div>`;
	hud.querySelector('.grip').style.backgroundImage = `url("${pictures.rest}")`;
	hudHost.style.display = 'none';
	document.body.append(hudHost);
	const HUD_KEY = 'hud-position-v1';
	let hudPos = null;
	try { const p = api.preferences.get(HUD_KEY, null); if (Number.isFinite(p?.x) && Number.isFinite(p?.y)) hudPos = p; } catch {}
	const placeHud = () => {
		const w = hudHost.offsetWidth || 200, h = hudHost.offsetHeight || 30;
		const x = hudPos ? hudPos.x : Math.round(innerWidth / 2 - w / 2);
		const y = hudPos ? hudPos.y : 6;
		Object.assign(hudHost.style, { left: Math.max(0, Math.min(x, innerWidth - w)) + 'px', top: Math.max(0, Math.min(y, innerHeight - h)) + 'px' });
	};
	placeHud();
	addEventListener('resize', placeHud);
	{
		const grip = hud.querySelector('.hud'); // v1.8.0: drag it anywhere but on its buttons
		let d = null;
		grip.addEventListener('pointerdown', (e) => { if (e.button || e.target.closest('button')) return; e.stopPropagation(); grip.classList.add('drag'); const r = hudHost.getBoundingClientRect(); d = { id: e.pointerId, x: e.clientX, y: e.clientY, l: r.left, t: r.top }; grip.setPointerCapture(e.pointerId); });
		grip.addEventListener('pointermove', (e) => { if (!d || e.pointerId !== d.id) return; e.stopPropagation(); hudPos = { x: Math.round(d.l + e.clientX - d.x), y: Math.round(d.t + e.clientY - d.y) }; placeHud(); });
		const end = (e) => { if (!d || e.pointerId !== d.id) return; d = null; grip.classList.remove('drag'); if (hudPos) try { api.preferences.set(HUD_KEY, hudPos); } catch {} };
		grip.addEventListener('pointerup', end);
		grip.addEventListener('pointercancel', end);
	}
	for (const ev of ['pointerdown', 'mousedown', 'click', 'wheel']) hud.addEventListener(ev, (e) => e.stopPropagation());
	hud.querySelector('.go').addEventListener('click', () => { if (engine.isRunning()) engine.stop('Stopped'); else startSaved(); });
	hud.querySelector('.gear').addEventListener('click', () => open());
	function renderHud(v) {
		const put = (sel, text) => { const el = hud.querySelector(sel); if (el.textContent !== text) el.textContent = text; };
		const line = `${v.state}${v.reason ? ` — ${v.reason}` : ''}`;
		put('.txt span', line);
		const tip = `${line}\nDrag to move`; // the pill keeps its width: the whole text is here
		if (hud.querySelector('.txt').title !== tip) hud.querySelector('.txt').title = tip;
		const s = v.session;
		put('.txt b', v.running && s ? `Huntcraft · ${time(s.secs)} · ${short(s.kills)} kill${s.kills === 1 ? '' : 's'}` : 'Huntcraft');
		const go = hud.querySelector('.go');
		put('.go', v.running ? 'Stop' : 'Start');
		go.classList.toggle('stop', v.running);
	}

	// ---------------------------------------------------------------- character, maps, keys
	function startSaved() {
		let p = null;
		try { p = api.preferences.get(profileKey(charId), null); } catch {}
		if (!p) { open(); flash('Set up your hunt, then press Save & Start'); return; }
		engine.start(p);
	}
	function syncCharacter() {
		let snap;
		try { snap = api.snapshot(); } catch { return; }
		const id = snap.player?.characterId || 0;
		const name = snap.player?.name || '';
		if (id && id !== charId) {
			charId = id; charName = name; learned = null; mapList = null;
			loadProfile();
			renderTab();
		} else if (name) charName = name;
	}
	api.on('map:enter', () => {
		syncCharacter();
		hudHost.style.display = '';
		placeHud();
		mapList = null;
		if (win.isOpen()) renderTab();
	});
	api.on('map:leave', () => { hudHost.style.display = 'none'; }, { replay: false });
	try { api.on('exit', () => { hudHost.style.display = 'none'; engine.stop(''); }, { replay: false }); } catch {}
	api.on('connection', (c) => { if (c?.status !== 'connected') { charId = 0; learned = null; } });

	const keyAbort = new AbortController();
	addEventListener('keydown', (e) => {
		if (e.code !== draft.keys.toggle) return;
		if (e.ctrlKey || e.altKey || e.metaKey || e.shiftKey || e.repeat || e.isComposing) return;
		try { if (!api.input.state().canMove) return; } catch { return; }
		if (api.input.shortcutConflict(e.keyCode || e.which)) return;
		e.preventDefault();
		e.stopImmediatePropagation();
		if (engine.isRunning()) engine.stop('Stopped'); else startSaved();
	}, { capture: true, signal: keyAbort.signal });

	const paintSession = (v) => { const el = pane('session').querySelector('.sess'); if (el) el.innerHTML = sessionHtml(v); };
	let wasRunning = false;
	engine.subscribe((v) => { renderHud(v); renderFoot(v); if (win.isOpen() && tab === 'session') { if (v.running !== wasRunning) renderTab(); else paintSession(v); } wasRunning = v.running; if (win.isOpen() && tab === 'combat') paintStatus(v); });
	// Buff timers count down: refresh the status lines once a second while the Combat tab is showing.
	const statusTimer = setInterval(() => { if (engine.isRunning()) { renderHud(engine.view()); if (win.isOpen() && tab === 'session') paintSession(engine.view()); } if (win.isOpen() && tab === 'combat' && engine.isRunning()) paintStatus(engine.view()); }, 1000);

	function open() {
		syncCharacter();
		if (!charId) return;
		win.show();
		renderTab();
		renderFoot(engine.view());
		engine.hello().then(() => { if (tab === 'profile') renderTab(); });
	}

	return {
		open,
		toggle() { if (win.isOpen()) win.hide(); else open(); },
		dispose() { clearInterval(statusTimer); keyAbort.abort(); removeEventListener('resize', placeHud); hudHost.remove(); },
	};
}
