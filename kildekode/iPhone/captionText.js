function key(s) {
  return s
    .toLowerCase()
    // Quotes can turn into accented glyphs before an interjection.
    // Fold only the comparison key, never the text spoken to the listener.
    .replace(/(^|[^\p{L}\d])(?:i?[\u1ea0-\u1ef9][i\u1ea0-\u1ef9]{0,3})?[aåä]h(?=\s+\p{L})/gu,'$1ah')
    .replace(/[^a-zæøåéü0-9]+/g, ' ')
    .trim();
}
// Join only a split standalone reply. Spaces in ordinary sentences
// (including two short words) are significant.
const reply = /^(?:ja|nej|jo|tak|hej|farvel|okay|stop|undskyld|måske|fint|vent|hallo|godnat)$/i;
function joinReply(line) {
  const word = line.replace(/[\s.!?…]/g,'');
  return reply.test(word) && !/[.!?…].*\p{L}/u.test(line) ? line.replace(/ /g,'') : line;
}

// Treat a vertical stroke as a preposition only before a definite
// place/time, a calendar expression or a location after a suitable verb.
// In particular, "1 uge", "1 billet", "1. maj" and "V1" are numbers.
function repairLetters(line) {
  // Keep the English "on" in titles and distinguish e.g. "kraver" from "kræver".
  line = line
    .replace(/^(\s*[-–—]?\s*)([Ff])ortal(?= (?:mig|os|ham|hende|dem|om|lige|hvad|hvor|hvordan|hvem)\b)/u,'$1$2ortæl')
    .replace(/(^|[^\p{L}])([Hh])ved(?= (?:jeg|du|vi|han|hun|de|det|der|er|har|vil|kan|skal|gør|fanden)\b)/gu,'$1$2vad')
    .replace(/(^|[^\p{L}])([Dd]er) or (?=(?:ingen|ikke|intet|en|et|nogle|noget) )/gu,'$1$2 er ')
    .replace(/(^|[^\p{L}])([Dd]et|[Dd]en|[Dd]e) handler (?:on|oa) (?=\p{L})/gu,'$1$2 handler om ')
    .replace(/(^|[^\p{L}])([Nn])[ae]rmer (?=sig\b)/gu,'$1$2ærmer ')
    .replace(/(^|[^\p{L}])(nærmer sig) 1 (?:on|en) (?=[a-zæøå]{3})/gu,'$1$2 i en ')
    .replace(/(^|[^\p{L}])([Ll]ad os|skal|skulle|vil|ville|kan|kunne|må|måtte) kore(?=\s|[.!?,…]|$)/gu,'$1$2 køre')
    .replace(/(^|[^\p{L}])(køre|tage|gå) on (?=(?:lille|kort|lang|hurtig|sidste|ny) [a-zæøå]{3})/gu,'$1$2 en ')
    .replace(/(^|[^\p{L}])([Uu])dmarket(?!\p{L})/gu,'$1$2dmærket')
    .replace(/(^|[^\p{L}])fangs(?:el(?:s(?:straf|dom|betjent|celle))?|let|ler)(?!\p{L})/giu,
      match=>match.replace('a','æ').replace('A','Æ'))
    .replace(/\bpr[øo]vel[øeo]s(?=lad(?:t|else|elsen)(?!\p{L}))/gu,'prøveløs')
    .replace(/(\d)(år)(?!\p{L})/giu,'$1 $2')
    .replace(/(\d[-–])arig(e|t|es)?(?![\p{L}\d])/gu,'$1årig$2')
    .replace(/(^|[^\p{L}])(det|han|hun|jeg|du|vi|man) kraver(?!\p{L})/giu,'$1$2 kræver')
    .replace(/(^|[^\p{L}])(at|vil|ville|kunne|kan|skal|skulle|må|måtte)( ikke| aldrig)? drabe(?!\p{L})/gu,'$1$2$3 dræbe')
    .replace(/(^|[^\p{L}])drabt(?!\p{L})/gu,'$1dræbt')
    .replace(/(^|[^\p{L}])(jeg|han|hun|vi|du|de|og) grad(?= og [a-zæøå]{2,}(?:ede|te|de)(?!\p{L}))/giu,'$1$2 græd');
  if (!/[1äãăâú\u1ea0-\u1eb7]/i.test(line)) return line;
  return line
    .replace(/(^|\s)(indenom|udenom|forbi|drejede|væltede|skred|overhalede) 1 (sidste|næste|første) sving(?![\p{L}\d])/giu,'$1$2 i $3 sving')
    .replace(/(^|\s)(er|var|bor|boede|står|stod|sidder|sad|ligger|lå) 1 (?=(?:en|et) [a-zæøå]{3})/gu,'$1$2 i ')
    .replace(/(^|[^\p{L}])(født|døde|[a-zæøå]{3,}(?:et|en|te|ede|dt)) 1 (?=(?:19|20)\d{2}(?:[.,!? ]|$))/gu,'$1$2 i ')
    .replace(/\b(fængsel|hospital|skole|by|hotel|station) 1 (?=[A-ZÆØÅ][a-zæøå]{2,}(?:[.,!? ]|$))/g,'$1 i ')
    .replace(/(^|[^\p{L}\d])1(?=(?:kke|nd|gen|ngen|ntet|midlertid|ndtil|nderst)(?![\p{L}\d]))/gu,'$1i')
    .replace(/(^|\s)1 (?=(?:mit|mine|din|dit|dine|sin|sit|sine|vores|jeres|deres|hans|hendes|den|det|de) [a-zæøå]{3})/g,'$1i ')
    .replace(/(^|\s)1 (?=(?:øjeblikket|tiden|verden|byen|huset|bilen|sengen|døren|haven|skolen|butikken|køkkenet|rummet|skoven|vandet|munden|morgenstunden|aftes|morges)(?![\p{L}\d]))/gu,'$1i ')
    .replace(/(^|\s)1 (?=(?:sidste|næste|første) (?:ende|omgang|uge|måned|time|sæson|runde|øjeblik|weekend|år)(?![\p{L}\d]))/gu,'$1i ')
    .replace(/\b(bor|boede|bosat|arbejder|arbejdede|født|opholder sig) 1 (?=[A-ZÆØÅ][a-zæøå]{2,}(?:[.,!?]|$))/g,'$1 i ')
    .replace(/\p{L}+/gu, word => {
      if (!/[äãăâú\u1ea0-\u1eb7]/i.test(word)) return word;
      const fixed = word.replace(/[äãăâ\u1ea0-\u1eb7]/gi,c=>c===c.toUpperCase()?'Å':'å').replace(/ú/g,'u');
      return /^(?:på|så|må|nå|gå|få|stå|slå|lå|dårlig|lås|også|bånd(?:et|ene)?|hånd(?:en)?|efterhånden|kun|du|hun|nu|ud|under|uden|hus|kunne)$/i.test(fixed)
        ? fixed : word;
    });
}
function clean(s) {
  return s
    .split('\n')
    .map((l) =>
      repairLetters(l)
        // A faint slash can disappear from one frame of the same speed.
        .replace(/(\d)\s*km(?:\s*\/\s*|\s+)[th](?![\p{L}\d])/giu,'$1 kilometer i timen')
        .replace(/^[›"”]\s*(?=[A-ZÆØÅ][^"“”‹›]+[.!?]$)/u,'')
        .replace(/\s+([.!?])(?=\s+\p{L})/gu,'$1')
        .replace(/(\d\s*[!?])I$/, '$1')
        .replace(/\b0g(?=\s|$)/g,'Og')
        .replace(/([.!?…])\s*[NL]$/,'$1')
        .replace(/[şś]/g,'s').replace(/â/g,'a')
        .replace(/^Hv(?:ore an| dan)(?= [a-zæøå]+ .+\?$)/,'Hvordan')
        .replace(/\s*[•\ufffe\uffff]\s*$/,'.')
        .replace(/(\b(?:hvad|hvor|hvornår|hvorfor|hvordan|hvem|hvilke[ntr]?)\b.*)ß\s*$/i, '$1?')
        .replace(/[|\\/+*#=<>~^_@&$€£×÷•♪♫{}\ufffe\uffff]+/g, ' ')
        .replace(/^[\s.…:,;!?–—-]+/, '')
        .replace(/\s+/g, ' ')
        .trim(),
    )
    .map(joinReply)
    .filter((l) => key(l).length >= 2)
    .join('\n')
    // Keep durations such as "1 dag tilbage" and "1 dag for sent".
    .replace(/(^|[^\p{L}])((?:prøve)?løsladt|udskrevet|sendt|hentet|flyttet|kom|rejste|ankom|ankommer|kommer|rejser|mødes|skete|sker)([\n ])1 dag(?= (?:fra|til|på) |[.!?,]|$)/gu,'$1$2$3i dag')
    .replace(/^[wW]\s+(?=[A-ZÆØÅ][a-zæøå]+\s+\w)/, '');
}

module.exports = { key, clean, reply };
