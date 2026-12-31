// O QUE É FEITO PARA CRIANÇA (perfil infantil do app de TV). Idade indicada não basta: comédia de adulto também
// pode ser "12 anos". Aqui entram só títulos infantis, de família e desenhos, achados no Wikidata (dados livres, CC0),
// pelo número do TMDB (filmes) e pelo nome em português e inglês (filmes e séries), mais as listas feitas à mão abaixo.
import { log } from './util.js';

/** Mesma conta do app (lib/search_util.dart → searchNorm e lib/titles.dart → titleKey). Mudou aqui, muda lá. */
export function norm(s) {
  const from = 'áàâãäéèêëíìîïóòôõöúùûüçñ'; const to = 'aaaaaeeeeiiiiooooouuuucn';
  return [...String(s).toLowerCase()].map((c) => { const i = from.indexOf(c); return i >= 0 ? to[i] : c; }).join('').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
}
export const key = (s) => norm(String(s).replace(/[([][^)\]]*[)\]]/g, ' ')).replace(/ (19|20)\d\d$/, '').replace(/^(o|a|os|as|um|uma|the) (?=.)/, '');
/** Nome vira um número de 40 bits: ocupa pouco e não repete. */
export function hash(k) {
  let a = 0x811c9dc5; let b = 0x1234567;
  for (let i = 0; i < k.length; i++) { a = Math.imul(a ^ k.charCodeAt(i), 0x01000193) >>> 0; b = Math.imul(b + k.charCodeAt(i), 0x5bd1e995) >>> 0; b = (b ^ (b >>> 13)) >>> 0; }
  return a * 256 + (b & 0xff);
}

// ---------- listas feitas à mão (nome começa por... ou contém) ----------
/** Franquias infantis: entram mesmo que o Wikidata não tenha a parte 2, 3, o especial de Natal... */
export const YES = [
  // filmes
  'toy story|meu malvado favorito|minions|shrek|gato de botas|era do gelo|procurando (nemo|dory)|divertida mente|monstros s ?a|universidade monstros|monstros no trabalho|carros( [23])?$|carros na estrada|avioes( 2)?$|os incriveis( 2)?$|incriveis$|ratatouille|wall e$|up altas aventuras|valente$|viva a vida e uma festa|luca$|red crescer e uma fera|elementos$|elio$|lightyear|dois irmaos uma jornada|bom dinossauro|vida de inseto|frozen|moana|enrolados|zootopia|encanto$|detona ralph|wifi ralph|operacao big hero|princesa e o sapo|irmao urso|lilo stitch|rei leao|guarda do leao|mufasa|aladdin|pequena sereia|bela e a fera|branca de neve|cinderela|bela adormecida|pinoquio|peter pan|dumbo|bambi|mogli|tarzan|mulan|pocahontas|hercules( e| )?$|corcunda de notre dame|dalmatas|dama e o vagabundo|aristogatas|bernardo e bianca|alice no pais das maravilhas|oliver e suursinho pooh|christopher robin|planeta do tesouro|nova onda do imperador|galinho chicken little|bolt supercao|familia do futuro|mundo estranho|wish o poder',
  'madagascar|penguins? de madagascar|pinguins de madagascar|kung fu panda|como treinar (o )?seu dragao|dragoes (equipe|corrida|pilotos|os nove)|trolls|poderoso chefinho|croods|turbo$|megamente|bee movie|abominavel$|espanta tubaroes|sem floresta|os caras malvados|robo selvagem|capitao cueca|ruby marinho|hotel transilvania|ta chovendo hamburguer|angry birds|smurfs|emoji|casa monstro|pets a vida secreta|sing quem canta|lorax|horton|grinch|super mario|sonic|pokemon|detetive pikachu|lego|uma aventura lego|patrulha canina|paw patrol|bob esponja|rio( 2)?$|o touro ferdinando|ferdinando$|snoopy|peanuts|alvin e os esquilos|garfield|scooby|tom (e|and) jerry|looney|space jam|pica ?pau|pe pequeno|cegonhas|happy feet|paddington|pedro coelho|coraline|paranorman|kubo|boxtrolls|link perdido|shaun o carneiro|fuga das galinhas|wallace|piratas pirados|por agua abaixo|reino escondido|a lenda dos guardioes|origem dos guardioes|as aventuras de tintim|as tartarugas ninja|tartarugas ninja|barbie|monster high|my little pony|meu pequeno pony|polly pocket|hot wheels|transformers o inicio|thomas e seus amigos|bakugan|beyblade|playmobil|clifford|sid o cientista|diario de um banana|esqueceram de mim|babe o stuart little|air bud|bud o cao|zathura|jumanji|nanny mcphee|fabrica de chocolate|wonka|harry potter|cronicas de narnia|historia sem fim|goonies|et o extraterrestre|e t o extraterrestre|pequenos espioes|sharkboy|noite no museu|escola de rock|flicka|free willy|lassie|mary poppins|novica rebelde|magico de oz|enola|descendentes|high school musical|camp rock|zombies( [234])?$|abracadabra|santa clausula|meu papai e noel|klaus$|expresso polar|um conto de natal|arthur e os minimoys|space dogs|fixies|masha e o urso|snow queen|rainha da neve|reino gelado|zack e a ilha|bigfoot junior|pe grande filho|filho do pe grande|as aventuras de sammy|robinson crusoe|o parque dos sonhos|lino$|lino uma aventura|tito e os passaros|taina|o menino e o mundo|peixonauta|meu amigaozao|show da luna|turma da monica|licoes$|chico bento|cascao|cebolinha|detetives do predio azul|d p a|dpa|luccas neto|gato galactico|enaldinho|maria clara e jp|carrossel|chiquititas|cumplices de um resgate|poliana|as aventuras de poliana|xuxa|trapalhoes|sitio do pica|castelo ra tim bum|menino maluquinho|pluft|tinker ?bell|tinkerbell|sininho|turma do balao|cao e raposa|o cao e a raposa',
  // séries e desenhos
  'dragon ball|cavaleiros do zodiaco|familia dinossauros|fantastico mundo de bobby|pinypon|batutinhas|doutor dolittle|dr dolittle|dolittle|pequeno principe|familia addams|lilo lilo crocodilo|marley (e|and) eu|encantada$|desencantada$|gatos no museu|parque dos sonhos|baba quase perfeita|uma baba quase|querida encolhi|querida estiquei|karate kid|o bom gigante amigo|bom gigante amigo|peter rabbit|extraordinario$|meu amigo o dragao|meu amigo enzo|hachi|sempre ao seu lado|quatro vidas de um cachorro|juntos para sempre|a caminho de casa|orion e o escuro|a fera do mar|fera do mar|nimona$|os mitchell|familia mitchell|mitchells|klaus|vivo$|a jornada de vivo|wendell|next gen|a jornada de jin|jin e o dragao|dragao dos desejos|o dragao do meu pai|dragao do meu pai|super monstros|pequenos grandes herois|we can be heroes|pequenos grandes|missao pijamas|yes day|dia do sim|a loja magica|o menino que descobriu o vento|escola do bem|deu a louca|a turma|supercampeoes|carrinhos|trem da alegria|balao magico|arca de noe|abelha maya|abelhinha|porquinho|leaozinho|sapatinho vermelho|sete anoes|tres porquinhos|chapeuzinho|joao e o pe|mundo magico|o segredo dos animais|segredo dos animais|segredos dos animais|dora a aventureira|dora e a cidade|dora e os amigos|lacos$|turma da monica lacos|monica toy|monica e a turma|stitch o filme|franklin e|bernard$|blaze e os|martha fala|didi (o|quer|e a|na|no|cacador)|spirit (o corcel|cavalgando|untamed|livre)|beethoven$|beethoven [2-8o]|matilda$|matilda o musical|robos$|babe o porquinho|cao e raposa|o cao e a raposa|as visoes da raven|sid o cientista|peppa|bluey|masha|galinha pintadinha|mundo bita|bita|turma do folclore|patati patata|bento e toto|cocorico|pocoyo|backyardigans|dora a aventureira|go diego|bubble guppies|umizoomi|pj masks|super wings|ladybug|miraculous|winx|clube das winx|ben 10|jovens titas|os jovens titas|teen titans|tres espias demais|kim possible|phineas|gravity falls|a casa da coruja|amphibia|star vs|star contra|hora de aventura|apenas um show|incrivel mundo de gumball|gumball|clarencio|steven universo|ursos sem curso|irmao do jorel|laboratorio de dexter|dexter s lab|meninas superpoderosas|johnny bravo|du dudu|coragem o cao|vaca e o frango|mansao foster|mucha lucha|as trapalhadas de flapjack|chowder|kids next door|kid vs kat|padrinhos magicos|os padrinhos|jimmy neutron|danny phantom|rugrats|thornberrys|hey arnold|catdog|rocket power|os castores|angry beavers|avatar a lenda|lenda de aang|lenda de korra|loud house|the loud|casagrandes|harvey beaks|henry danger|the thundermans|thundermans|icarly|drake (e|and) josh|victorious|brilhante victoria|sam (e|and) cat|ned manual|zoey 101|big time rush|kally|soy luna|sou luna|violetta|hannah montana|feiticeiros de waverly|zack e cody|zack (e|and) cody|gemeos a bordo|boa sorte charlie|austin (e|and) ally|jessie$|bunk d|campista|liv e maddie|liv (e|and) maddie|agente k c|as visoes da raven|girl meets world|o mundo e das garotas|garota conhece o mundo|doutora brinquedos|princesinha sofia|sofia a primeira|elena de avalor|jake e os piratas|casa do mickey|mickey|minnie|pato donald|ducktales|duck tales|darkwing|tico e teco|turma do pateta|a turma do pateta|pateta|timao e pumba|recreio$|hora do recreio|manny maos|handy manny|os imaginadores|imagination movers|vampirina|fancy nancy|puppy dog pals|bingo e rolly|t o t s|spidey e seus|homem aranha e seus|super choque|liga da justica (acao|action)|batman os bravos|he man|she ra|thundercats|caverna do dragao|smilinguido|os flintstones|flintstones|jetsons|ze colmeia|corrida maluca|manda chuva|dom pixote|pepe legal|formiga atomica|space ghost|popeye|pantera cor de rosa|gasparzinho|penelope charmosa|dick vigarista|turma do ze|bob o construtor|bob construtor|postman pat|pingu|teletubbies|barney|caillou|arthur$|babar$|little einsteins|pequenos einsteins|baby einstein|lazytown|vila sesamo|sesame street|hi 5|discovery kids|doki|ready jet go|dinotrem|dino trem|daniel tigre|super why|charlie e lola|angelina ballerina|ruby gloom|curious george|george o curioso|mister maker|artur e os|zou|oggy|marsupilami|garfield show|grizzy|zig (e|and) sharko|larva$|booba|cocomelon|little baby bum|blippi|numberblocks|alphablocks|octonautas|octonauts|gigantosaurus|a guarda do leao|rusty rivets|abby hatcher|nella|butterbean|shimmer|sunny day|top wing|kit e as|gabby|a casa magica da gabby|gabbys? dollhouse|carmen sandiego|hilda$|a era do cristal|boss baby|spirit cavalgando|trollhunters|cacadores de trolls|os 3 la embaixo|captain underpants|as epicas aventuras do capitao|digimon|doraemon|yo kai|yu gi oh|sakura card|cardcaptor|hamtaro|super campeoes|captain tsubasa|medabots|monster rancher|heidi|chaves$|chapolin|art attack|mundo da lua|cocorico|gaby estrella|valentins|escola de genios|bugados|vamos brincar com|tronquinho|historietas assombradas|sitio do picapau|as aventuras de chuck|power rangers|dinossauro rei|beyblade|inazuma|pretty cure|smile precure|glitter force|matt oficina|oficina do mickey|sr batata|mr bean',
  // conferidos com uma lista de 400 títulos conhecidos (dezembro/2026)
  'soul$|hop rebelde|hop$|hook a volta|paddington|aventuras de paddington|malevola|cruella$|101 dalmatas|102 dalmatas|teen beach|leo$|ponyo|duende em nova york|aventuras de pi$|flow$|migracao$|percy jackson|ponte para terabitia|skate no gelo|pets 2|muppets|spirit|rango$|ultimo guardiao da floresta|goonies|space jam|free willy|stuart little|sexta feira muito louca|operacao cupido|escola do rock|escola de rock|meu primeiro beijo|uma aventura congelante|festa no ceu|bolt|nim s island|ilha da imaginacao|pequena grande vida de|cocorico|galinha pintadinha|mundo bita',
  'masha e o urso|masha$|urso e masha|h2o|castores pirados|no ritmo|ritmo quente disney|lab rats|ratos de laboratorio|ryder e|meu pequeno ponei|rei julien|saudem todos o rei julien|aventuras do gato de botas|punky|alf$|alf o eteimoso|casa da coruja|morphle|ms rachel|onibus magico|leo e tig|principe dragao|cory na casa branca|feiticeiros|programa de talentos|agente k c|kc undercover|bunk d|raven|liv e maddie|acampados|henry danger|perigo force|danger force|thundermans|irmao do jorel|bento batuque|bebefinn|baby shark|pinkfong|cleo e cuquin|reino infantil|vaca lola|farm(ees| de zenon)|granja de zenon|bichikids|toquinho|palavra cantada|meu amigaozao|esquadrao (do )?bizarro$|fishtronaut|charlie e lola|pocoyo|numberblocks|alphablocks|storybots|ask the storybots|gabby|hilda$|ada batista|izzy|bluey|bing$|hey duggee|sarah e o pato|ben e holly|pequeno reino de ben|pj masks|heroi de pijama|simon$|molang|miffy|maya|abelha maya|heidi$|nils holgersson|vicky o viking|marsupilami|asterix|idefix|lucky luke|tintim|aventuras de tintim',
].join('|');
/** Nunca entra, mesmo com nome parecido. */
export const NEVER = 'one piece|supernatural|sobrenatural|heroes$|parcas|candidato honesto|vai que cola|minha mae e uma peca|os normais|se eu fosse voce|de pernas pro ar|loucas pra casar|ate que a sorte|muita calma|american pie|se beber|todo mundo em panico|branquelas|esposa de mentirinha|norbit|vovo zona|farofeiros|to ryca|click$|gente grande|ted( 2)?$|festa da salsicha|cinquenta tons|365 dias|amante|vegas|sexo|nudez|pecado|prazer|bordel|prostitut|assassin|massacre|chacina|psicopata|serial killer|demonio|exorcis|possuid|zumbi|annabelle|invocacao do mal|chucky|brinquedo assassino|cemiterio maldito|it a coisa|jogos mortais|panico( [0-9])?$|halloween (kills|ends)|sexta feira 13|hora do pesadelo|banana fish|attack on titan|ataque dos titas|death note|elfen lied|tokyo ghoul|chainsaw|jujutsu|demon slayer|kimetsu|berserk|hellsing|parasyte|devilman|cyberpunk|baki$|baki (o|hanma)|kengan|vinland|akame|goblin slayer|highschool dxd|kill la kill|prison school|mirai nikki|one punch|hotel hazbin|smiling friends|primal$|metalocalypse|aqua teen|frango robo|moral orel|mr pickles|superjail|venture bros|close enough|duncanville|clone high|velma$|harley quinn|arlequina|creature commandos|central park|human resources|inside job|farzar|chicago party|hoops|q force|agent elvis|agente elvis|blood of zeus|sangue de zeus|castlevania|dota dragon|pacific rim|blue eye samurai|samurai de olhos azuis|entergalactic|the midnight gospel|undone|tuca e bertie|great north|king of the hill|o rei do pedaco|the critic|duckman|daria$|celebrity deathmatch|cleveland show|unsupervised|allen gregory|napoleon dynamite|animais fantasticos dumbledore';

// ---------- Wikidata ----------
const G = { child: 'wd:Q2143665', family: 'wd:Q1361932', anim: 'wd:Q202866 wd:Q29168811 wd:Q28968258 wd:Q28968511 wd:Q18089587' };
const HARD = 'wd:Q200092 wd:Q599558 wd:Q185529 wd:Q172067 wd:Q853630 wd:Q138831212 wd:Q3072049 wd:Q5778924 wd:Q18355406 wd:Q2484376 wd:Q3990883 wd:Q4765076';
const SOFT = 'wd:Q1054574 wd:Q860626 wd:Q118612349 wd:Q959790 wd:Q369747 wd:Q93204 wd:Q645928 wd:Q20442589 wd:Q586250 wd:Q2421031 wd:Q1788980 wd:Q172980 wd:Q21590660';
const KIDS_TV = 'wd:Q1273568 wd:Q1361932 wd:Q178840 wd:Q18022096 wd:Q27912070 wd:Q107040579 wd:Q1452460 wd:Q1076052 wd:Q104587761 wd:Q2143665 wd:Q91106056';
const ANIM_TV = 'wd:Q581714 wd:Q117467246';
const NETS = 'wd:Q154958 wd:Q178837 wd:Q708290 wd:Q1789910 wd:Q936111 wd:Q935802 wd:Q1858139 wd:Q1183935 wd:Q313621 wd:Q3245159 wd:Q1081049 wd:Q945825 wd:Q18878 wd:Q170149 wd:Q2378052 wd:Q157906 wd:Q2625212 wd:Q5281934 wd:Q858771 wd:Q613405 wd:Q2692713 wd:Q3030381 wd:Q313173 wd:Q7047483 wd:Q1985664 wd:Q378852 wd:Q2542090 wd:Q1985439 wd:Q2745038 wd:Q5571264 wd:Q2014847 wd:Q4406343';
/** Categorias do perfil infantil: filmes e séries. */
const GEN = {
  com: 'wd:Q157443 wd:Q40831 wd:Q9335576 wd:Q7696995 wd:Q170238 wd:Q859369 wd:Q761469 wd:Q1637212 wd:Q2678111',
  act: 'wd:Q188473 wd:Q343782 wd:Q111997258 wd:Q1033891',
  adv: 'wd:Q319221 wd:Q56064758 wd:Q21802675 wd:Q1436734 wd:Q2096633 wd:Q222639',
  fan: 'wd:Q157394 wd:Q98526245 wd:Q132311 wd:Q1957385 wd:Q699 wd:Q794912 wd:Q752321',
  mus: 'wd:Q842256 wd:Q2743 wd:Q132083517 wd:Q1548170',
  sci: 'wd:Q471839 wd:Q24925 wd:Q140472311 wd:Q1535153 wd:Q141622854 wd:Q1080374',
  nat: 'wd:Q28026639',
  mis: 'wd:Q1200678 wd:Q101898470 wd:Q25533274 wd:Q56878968',
  edu: 'wd:Q861402 wd:Q1153173 wd:Q104587761 wd:Q1076052 wd:Q5341265',
};
// Filme de aventura, fantasia ou Natal que não está marcado como infantil: entra se a idade for até 10 anos.
const FUN = 'wd:Q319221 wd:Q157394 wd:Q28026639 wd:Q1957385 wd:Q1535153 wd:Q2096633 wd:Q663106 wd:Q25110269';
const names = "rdfs:label ?l FILTER(LANG(?l) IN ('pt','pt-br','en'))";
const other = "skos:altLabel ?l FILTER(LANG(?l) IN ('pt','pt-br'))"; // outros nomes no Brasil e em Portugal
const is = (list) => `VALUES ?g { ${list} } { ?f wdt:P136 ?g } UNION { ?f wdt:P31 ?g }`;
const Q = {
  child: `SELECT DISTINCT ?t WHERE { ${is(G.child)} ?f wdt:P4947 ?t }`,
  family: `SELECT DISTINCT ?t WHERE { ${is(G.family)} ?f wdt:P4947 ?t }`,
  anim: `SELECT DISTINCT ?t WHERE { ${is(G.anim)} ?f wdt:P4947 ?t }`,
  japan: `SELECT DISTINCT ?t WHERE { ${is(`${G.anim} wd:Q20650540`)} ?f wdt:P495 wd:Q17 ; wdt:P4947 ?t }`,
  hard: `SELECT DISTINCT ?t WHERE { VALUES ?g { ${HARD} } ?f wdt:P136 ?g ; wdt:P4947 ?t }`,
  soft: `SELECT DISTINCT ?t WHERE { VALUES ?g { ${SOFT} } ?f wdt:P136 ?g ; wdt:P4947 ?t }`,
  title: `SELECT DISTINCT ?t ?l WHERE { ${is(`${G.child} ${G.family} ${G.anim}`)} ?f wdt:P4947 ?t ; ${names} }`,
  title2: `SELECT DISTINCT ?t ?l WHERE { ${is(`${G.child} ${G.family} ${G.anim}`)} ?f wdt:P4947 ?t ; ${other} }`,
  loose: `SELECT DISTINCT ?f ?l WHERE { ${is(`${G.child} ${G.anim}`)} ?f ${names} FILTER NOT EXISTS { ?f wdt:P4947 ?t } }`,
  loosebad: `SELECT DISTINCT ?f WHERE { ${is(`${G.child} ${G.anim}`)} { VALUES ?b { ${HARD} } ?f wdt:P136 ?b } UNION { ?f wdt:P495 wd:Q17 } }`,
  tvkids2: `SELECT DISTINCT ?f ?l WHERE { ${is(KIDS_TV)} ?f ${other} }`,
  tvanim2: `SELECT DISTINCT ?f ?l WHERE { ${is(ANIM_TV)} ?f ${other} }`,
  tvnets2: `SELECT DISTINCT ?f ?l WHERE { VALUES ?n { ${NETS} } ?f wdt:P449 ?n ; ${other} }`,
  fun: `SELECT DISTINCT ?t WHERE { VALUES ?g { ${FUN} } ?f wdt:P136 ?g ; wdt:P4947 ?t ; wdt:P577 ?d FILTER(YEAR(?d) >= 1990) }`,
  funtitle: `SELECT DISTINCT ?t ?l WHERE { VALUES ?g { ${FUN} } ?f wdt:P136 ?g ; wdt:P4947 ?t ; wdt:P577 ?d ; ${names} FILTER(YEAR(?d) >= 1990) }`,
  ...Object.fromEntries(Object.entries(GEN).map(([k, l]) => [`g_${k}`, `SELECT DISTINCT ?t WHERE { VALUES ?g { ${l} } ?f wdt:P136 ?g ; wdt:P4947 ?t }`])),
  ...Object.fromEntries(Object.entries(GEN).map(([k, l]) => [`s_${k}`, `SELECT DISTINCT ?f WHERE { VALUES ?g { ${l} } VALUES ?k { wd:Q5398426 ${ANIM_TV} } ?f wdt:P136 ?g ; wdt:P31 ?k }`])),
  tvkids: `SELECT DISTINCT ?f ?l WHERE { ${is(KIDS_TV)} ?f ${names} }`,
  tvanim: `SELECT DISTINCT ?f ?l WHERE { ${is(ANIM_TV)} ?f ${names} }`,
  tvnets: `SELECT DISTINCT ?f ?l WHERE { VALUES ?n { ${NETS} } ?f wdt:P449 ?n ; ${names} }`,
  tvadult: `SELECT DISTINCT ?f WHERE { { ${is('wd:Q138600175 wd:Q53094 wd:Q20652466 wd:Q138603206 wd:Q20220309 wd:Q7225114 wd:Q172067 wd:Q9335577 wd:Q67175872 wd:Q200092')} } UNION { VALUES ?n { wd:Q131439 wd:Q2822823 } ?f wdt:P449 ?n } }`,
  tvbad: `SELECT DISTINCT ?f ?l WHERE { ${is('wd:Q138600175 wd:Q63952888 wd:Q1107 wd:Q5455086')} ?f ${names} }`,
  tvanime: `SELECT DISTINCT ?f WHERE { { ${is('wd:Q63952888 wd:Q1107 wd:Q100269041 wd:Q5455086')} } UNION { VALUES ?t { ${ANIM_TV} } ?f wdt:P31 ?t ; wdt:P495 wd:Q17 } }`,
};
/** CSV do Wikidata: 1ª coluna sem vírgula (número ou Q...), 2ª = nome. */
export function parse(csv) {
  return csv.split(/\r?\n/).slice(1).filter(Boolean).map((l) => {
    const at = l.indexOf(','); const id = (at < 0 ? l : l.slice(0, at)).replace(/^.*\//, '');
    const n = at < 0 ? '' : l.slice(at + 1); return [id, n.startsWith('"') ? n.slice(1, -1).replace(/""/g, '"') : n];
  });
}
/** no = filmes de 13 anos ou mais; free = conferidos até 12 (kids-ages.js). */
export function choose(d, no, free, low = []) {
  const S = Object.fromEntries(['child', 'family', 'anim', 'japan', 'hard', 'soft'].map((k) => [k, new Set(d[k].map((r) => Number(r[0])))]));
  const older = new Set(no); const ok = new Set(free); const never = new RegExp(`(^| )(${NEVER})`);
  const kid = new Set();
  for (const t of new Set([...S.child, ...S.family, ...S.anim])) {
    if (older.has(t)) continue;
    const child = S.child.has(t);
    if (S.hard.has(t) && !(child && ok.has(t))) continue;
    if (S.japan.has(t) && !child && !S.family.has(t) && !ok.has(t)) continue; // anime sem idade conhecida
    if (!child && !S.anim.has(t) && S.soft.has(t)) continue; // "família" que é romance, crime, guerra...
    kid.add(t);
  }
  // aventura, fantasia, Natal... com idade baixa confirmada (nunca só por falta de informação)
  const lowAge = new Set(low); const extra = new Set();
  for (const [t] of d.fun) { const n = Number(t); if (lowAge.has(n) && !older.has(n) && !S.hard.has(n) && !S.soft.has(n) && !kid.has(n)) { kid.add(n); extra.add(n); } }
  const films = new Set(); const shows = new Set(); const out = new Set();
  const good = (k) => k.length >= 4 && !never.test(k);
  for (const [t, l] of [...d.title, ...d.title2, ...d.funtitle.filter((r) => extra.has(Number(r[0])))]) { const k = key(l); if (kid.has(Number(t)) && good(k)) films.add(hash(k)); else if (kid.has(Number(t)) && never.test(k)) out.add(Number(t)); }
  for (const t of out) kid.delete(t);
  const lb = new Set(d.loosebad.map((r) => r[0]));
  for (const [f, l] of d.loose) { const k = key(l); if (!lb.has(f) && good(k) && k.includes(' ')) films.add(hash(k)); }
  const adult = new Set(d.tvadult.map((r) => r[0])); const anime = new Set(d.tvanime.map((r) => r[0])); const real = new Set(d.tvkids.map((r) => r[0]));
  for (const part of ['tvkids', 'tvanim', 'tvnets', 'tvkids2', 'tvanim2', 'tvnets2']) for (const [f, l] of d[part]) {
    if (adult.has(f) || (anime.has(f) && !real.has(f))) continue;
    const k = key(l); if (good(k)) shows.add(hash(k));
  }
  // Categorias: número do filme e nome da série.
  const genres = {}; const showOf = new Map();
  for (const part of ['tvkids', 'tvanim', 'tvnets', 'tvkids2', 'tvanim2', 'tvnets2']) for (const [f, l] of d[part]) { const h = hash(key(l)); if (shows.has(h)) (showOf.get(f) || showOf.set(f, new Set()).get(f)).add(h); }
  for (const g of Object.keys(GEN)) {
    const s = new Set(); for (const [f] of d[`s_${g}`]) for (const h of showOf.get(f) || []) s.add(h);
    genres[g] = { f: d[`g_${g}`].map((r) => Number(r[0])).filter((t) => kid.has(t)), s: [...s] };
  }
  genres.ani = { f: [...S.anim, ...S.japan].filter((t, i, a) => kid.has(t) && a.indexOf(t) === i), s: [] };
  const drawn = new Set(); for (const part of ['tvanim', 'tvanim2']) for (const [f] of d[part]) for (const h of showOf.get(f) || []) drawn.add(h);
  genres.ani.s = [...drawn];
  // Conhecidos que NÃO são infantis, para limpar as pastas de desenho: animação de adulto e anime.
  const bad = new Set(); for (const [f, l] of d.tvbad) { if (real.has(f) && !adult.has(f)) continue; const h = hash(key(l)); if (!shows.has(h)) bad.add(h); }
  const badf = [...S.anim, ...S.japan].filter((t) => !kid.has(t) && !older.has(t));
  return { kid: [...kid], films: [...films], shows: [...shows], bad: [...bad], badf: [...new Set(badf)], genres };
}
/** Aberto só nos testes: a regra inteira para um nome. */
export const reYes = () => new RegExp(`^(${YES})`);
export const reNever = () => new RegExp(`(^| )(${NEVER})`);
/** Uma pergunta ao Wikidata. A conexão às vezes cai no meio: tenta até 4 vezes, com calma. */
export async function ask(query) {
  for (let i = 1; ; i++) {
    try {
      const r = await fetch('https://query.wikidata.org/sparql', { method: 'POST', signal: AbortSignal.timeout(100_000), body: new URLSearchParams({ query }), headers: { Accept: 'text/csv', 'User-Agent': 'WappTV/1.0 (https://www.wapptv.tv)' } });
      if (!r.ok) throw new Error(`Wikidata respondeu ${r.status}`);
      return await r.text();
    } catch (e) { if (i >= 4) throw e; await new Promise((ok) => setTimeout(ok, 4000 * i)); }
  }
}
export async function fetchKidsList(no, free, low) {
  const d = {};
  for (const [k, query] of Object.entries(Q)) {
    d[k] = parse(await ask(query));
  }
  const out = choose(d, no, free, low);
  if (out.kid.length < 5000 || out.films.length < 5000 || out.shows.length < 9000 || out.bad.length < 4000) { log('Lista infantil incompleta:', out.kid.length, out.films.length, out.shows.length); throw new Error('lista infantil incompleta'); }
  return out;
}
