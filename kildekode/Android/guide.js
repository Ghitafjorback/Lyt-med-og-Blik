// The same action drives the visible button and spoken guidance.
function remedy(code, phone) {
  switch (code) {
    case 'cameraPermission':
      return ['Tillad kameraet i Indstillinger', 'Åbn Indstillinger', 'settings'];
    case 'denied': case 'url:-1009':
      return ['Giv Lyt med adgang til lokalt netværk', 'Åbn Indstillinger', 'settings'];
    case 'markFailed':
      return ['Billedet skal hentes igen', 'Prøv igen', 'mark'];
    case 'lost':
      return ['Jeg kan ikke finde tv’et. Få hele skærmen med.', 'Prøv igen', 'find'];
    case 'scan': case 'pin': case 'id': case 'http:401': case 'http:403':
      return ['Scan koden på din Blik igen', 'Scan kode', 'scan'];
    case 'store':
      return ['Koden blev ikke gemt', 'Scan igen', 'scan'];
    case 'forget':
      return ['Blik blev ikke glemt', 'Prøv igen', 'forget'];
    case 'voice':
      return ['Stemmen kunne ikke starte', 'Vælg stemme', 'chooseVoice'];
    case 'headphonesLost':
      return ['Hovedtelefonerne er afbrudt. Tilslut dem igen.', 'Fortsæt', 'resume'];
    case 'interrupted':
      return ['Lyden er sat på pause', 'Fortsæt', 'resume'];
    case 'cameraPaused':
      return ['Kameraet er på pause', 'Fortsæt', 'resume'];
    case 'web':
      return ['Siden kunne ikke åbnes. Tjek internetforbindelsen.', 'Luk', 'dismiss'];
    case 'cameraBusy':
      return ['Kameraet er optaget. Luk andre kameraer.', 'Prøv igen', 'resume'];
    case 'load':
      return ['Kunne ikke hente din Blik', 'Scan igen', 'scan'];
    default:
      return phone ? ['Kameraet svarer ikke', 'Prøv igen', 'resume'] :
        ['Tjek, at Blik er tændt', 'Forbind igen', 'connectBox'];
  }
}

function guidance(a) {
  const {tab, status, phone, listening, waiting, busy} = a;
  if (a.installing) return 'Lad strømmen være tilsluttet. Hold appen åben, mens Blik genstarter.';
  if (a.recovery?.code === 'lost' && tab==='camera' && (phone || status?.canMark))
    return 'Jeg kan ikke finde tv’et. Tryk på Markér selv og træk en ramme om skærmen. Eller tryk på Prøv igen.';
  if (a.problem) return a.problem + (a.recovery ? ' Tryk på ' + a.recovery.label + '.' : '');
  if (a.shutdownAccepted) return 'Blik lukker ned. Vent på de sidste korte grønne blink, før du tager strømmen fra. Den røde lampe viser strøm.';
  if (busy) return phone ? 'Kameraet starter. Hold telefonen stille.' : 'Jeg forbinder til Blik. Vent lidt.';
  if (tab === 'settings') {
    switch (a.setting) {
      case 'sound':
        return 'Vælg en stemme. Tryk på minus for langsommere tale eller plus for hurtigere tale. Under Vis undertekster kan du vælge, om teksten skal vises på Lyt.';
      case 'voice':
        return 'Tryk på en stemme. Vælg derefter Prøv stemmen for at høre den.';
      case 'measure':
        return 'Vælg kun målinger, hvis du vil holde undertekster private. Stop loggen for at slette den.';
      case 'updates':
        return updateStep(a) || (a.paired
          ? 'Tryk på Tjek opdateringer med internet. Du vælger selv, hvornår Blik skal opdateres.'
          : 'Tryk på Tjek opdateringer med internet for at hente den nyeste ordbog.');
      case 'device':
        if (!a.paired) return 'Scan koden på din Blik for at tilslutte kameraet.';
        if (phone || !status) return 'Forbind til Blik for at styre kameraet. Du kan også scanne en ny kode.';
        return 'Start vækker Blik fra dvale. Hvis du slukker helt, skal strømmen tages fra og sættes til igen.';
      case 'focus': {
        if (!status?.awake) return 'Start kameraet for at stille skarpt.';
        if (status.searching) return 'Jeg leder efter tv’et. Hold kameraet stille.';
        const focus = status.canFocus ? 'Slå autofokus fra, og træk skyderen, til billedet står skarpt.' : 'Kameraet stiller selv skarpt.';
        if (phone || typeof status.flipped !== 'boolean') return focus;
        if (listening) return 'Tryk på Pause, før du vender billedet. Du kan stadig ændre fokus.';
        return 'Vender billedet på hovedet? Tryk på Vend billedet. Blik finder selv dit tv igen. ' + focus;
      }
      case 'privacy':
        return 'Vælg et emne for at læse eller høre, hvordan dine oplysninger bruges.';
      case 'licenses':
        return 'Du må bruge, ændre og dele Lyt med efter reglerne i licensen. Du kan læse den her eller hente kildekoden på GitHub.';
      case 'gpl':
      case 'notices':
        return 'Her kan du læse licensteksterne på engelsk. Tryk på Tilbage for at finde kildekoden.';
      default:
        return a.available ? 'Der er en ny version til Blik. Vælg Opdateringer.' :
          'Vælg Oplæsning for at ændre stemmen eller tempoet. Du kan også bare trykke på Lyt og Start.';
    }
  }
  if (tab === 'box') {
    if (!a.paired) return 'Blik er et ekstra kamera til dit tv. Tryk på Scan kode for at tilslutte det.';
    if (phone) return 'Tænd Blik og tryk på Brug Blik.';
    if (status?.awake === false) return 'Blik er i dvale. Du kan vække kameraet her eller trykke på Start under Lyt.';
    return status?.awake ? 'Blik er forbundet. Tryk på Gå til Lyt.' : 'Tænd Blik og tryk på Find Blik.';
  }
  if (status?.searching) return 'Jeg leder efter tv’et. Hold kameraet stille.';
  if (waiting) return 'Jeg venter på billedet fra kameraet.';
  if (tab === 'camera') {
    if (!status?.awake) return phone ? 'Tryk på Åbn kamera.' : 'Tænd Blik, og tryk for at forbinde.';
    if (phone && status.manualTV) return 'Jeg bruger din ramme. Tryk på Find TV automatisk for at skifte tilbage.';
    if (!phone && !status.canMark) return 'Få hele tv’et med på billedet. Tryk på Find TV automatisk.';
    return 'Få hele tv’et med på billedet. Tryk på Find TV automatisk, eller vælg Markér selv og træk en ramme om skærmen.';
  }
  if (listening) return 'Jeg læser, når der er undertekster. Tryk på Pause for at stoppe.';
  if (phone) return 'Peg kameraet mod dit tv. Tryk på Start. Du kan skifte til Blik under Kamera.';
  if (status?.awake) return 'Blik er forbundet. Tryk på Start.';
  if (status?.awake === false) return 'Blik er i dvale. Tryk på Start for at vække kameraet og høre underteksterne.';
  return a.paired ? 'Tænd Blik. Tryk på Start.' : 'Tænd Blik. Scan koden på kameraet.';
}

function updateStep(a) {
  if (a.installing) return a.phase;
  if (a.updateNote) return a.updateNote;
  if (!a.available) return '';
  if (a.listening || a.demo) return 'Stop oplæsningen først';
  if (a.phone || !a.status) return 'Forbind Blik for at opdatere';
  if (a.status.searching) return 'Vent, mens kameraet finder dit tv';
  if (a.waiting) return 'Venter på billedet fra kameraet';
  return 'Version ' + a.release + ' er klar. Tryk på Opdatér Blik.';
}
module.exports = {remedy, guidance, updateStep};
