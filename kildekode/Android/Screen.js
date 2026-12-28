import React from 'react';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  View,
  Text,
  Pressable,
  StyleSheet,
  Image,
  ScrollView,
  Platform,
  ActivityIndicator,
  Switch,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Slider from '@react-native-community/slider';
import { guidance, updateStep } from './guide';
import iOSPrivacy from './privacy.json';
import androidPrivacy from './privacy.android.json';
const android = Platform.OS === 'android';
const phoneName = android ? 'Telefon' : 'iPhone';
const privacy = android ? androidPrivacy : iOSPrivacy;
import { beginDrag, dragRect, usable } from './tvRect';
import licenses from './modules/lyt/ios/Lyt.bundle/licenses.json';
import {
  ExternalLink,
  Download,
  RefreshCw,
  RotateCw,
  Volume2,
  Check,
  ChevronLeft,
  ChevronRight,
  ArrowUpRight,
  BookOpen,
  GitBranch,
  Mic,
  ShieldCheck,
  Unlink,
  Play,
  Pause,
  Smartphone,
  ScanLine,
  Crop,
  Captions,
  Camera,
  Headphones,
  Minus,
  Plus,
  ScanQrCode,
  Power,
  Moon,
  Sun,
  Wifi,
  X,
  Focus,
  Settings,
  Trash2,
  AudioLines,
} from 'lucide-react-native';

import Svg, { Path } from 'react-native-svg';

function BlikIcon({ size = 24, color }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path
        d="M1.5 12Q12 -3 22.5 12Q12 27 1.5 12Z M8.5 11v2M12 8.6v6.8M15.5 11v2"
        fill="none"
        stroke={color}
        strokeWidth={1.85}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

const ink = '#241637',
  purple = '#6630C1',
  lilac = '#EEE6FF',
  white = '#FFFFFF',
  slate = '#665677';
const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#F7F5FC' },
  body: { flexGrow: 1, paddingHorizontal: 19, paddingTop: 14, paddingBottom: 22, gap: 20 },
  middle: { flexGrow: 1, justifyContent: 'center', gap: 20, paddingBottom: 12 },
  group: { backgroundColor: white, borderRadius: 22, paddingHorizontal: 15 },
  item: { flexDirection: 'row', alignItems: 'center', minHeight: 67, paddingVertical: 10, gap: 12 },
  separator: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: '#E6DFEF' },
  dot: {
    width: 13,
    height: 13,
    borderRadius: 7,
    backgroundColor: '#C83364',
    borderWidth: 2,
    borderColor: white,
  },
  deviceIcon: { width: 162, height: 162, borderRadius: 81, backgroundColor: lilac, marginVertical: 12 },
  check: {
    position: 'absolute',
    right: 3,
    bottom: 2,
    width: 43,
    height: 43,
    borderRadius: 22,
    borderWidth: 4,
    borderColor: '#F7F5FC',
    backgroundColor: '#137459',
  },
  row: { flexShrink: 1, flexDirection: 'row', alignItems: 'center', gap: 10 },
  spread: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  card: { backgroundColor: white, borderRadius: 24, padding: 16, gap: 12 },
  title: { flexShrink: 1, fontSize: 27, letterSpacing: -0.9, fontWeight: '700', color: ink },
  label: { flexShrink: 1, fontSize: 18, fontWeight: '700', color: ink },
  icon: {
    height: 46,
    width: 46,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 23,
    backgroundColor: lilac,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    padding: 10,
    borderRadius: 17,
    minHeight: 50,
    flex: 1,
  },
  track: { backgroundColor: '#EAE5F3', borderRadius: 21, padding: 4, flexDirection: 'row' },
  nav: {
    backgroundColor: white,
    borderTopWidth: 1,
    borderTopColor: '#E9E4F1',
    paddingVertical: 9,
    flexDirection: 'row',
  },
  action: {
    borderRadius: 19,
    paddingHorizontal: 13,
    minHeight: 60,
    paddingVertical: 10,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 10,
  },
  stage: {
    overflow: 'hidden',
    borderRadius: 32,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 25,
    minHeight: 338,
    gap: 26,
  },
  small: { flexShrink: 1, fontSize: 15, fontWeight: '600', color: slate },
  film: {
    backgroundColor: '#211436',
    borderRadius: 22,
    overflow: 'hidden',
    justifyContent: 'center',
    alignItems: 'center',
  },
  center: { alignItems: 'center', justifyContent: 'center' },
});
function Tap({ name, hit, style, children, selected, disabled, hint }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={name}
      accessibilityHint={hint}
      accessibilityState={{ selected, disabled: !!disabled }}
      disabled={!!disabled}
      onPress={hit}
      style={({ pressed }) => [style, pressed && { opacity: 0.64 }, disabled && { opacity: 0.53 }]}
    >
      {children}
    </Pressable>
  );
}
function Round({ icon: Icon, name, hit, bg = lilac, color = purple, size = 23, disabled }) {
  return (
    <Tap name={name} hit={hit} disabled={disabled} style={[s.icon, { backgroundColor: bg }]}>
      <Icon size={size} color={color} strokeWidth={2.25} />
    </Tap>
  );
}
function Act({ icon: Icon, name, hit, light = false, danger = false, disabled = false }) {
  const fg = danger ? '#A3234D' : light ? purple : white;
  return (
    <Tap
      name={name}
      hit={hit}
      disabled={disabled}
      style={[s.action, { backgroundColor: danger ? '#FCE6ED' : light ? '#EEE5FF' : purple }]}
    >
      <Icon color={fg} size={24} />
      <Text style={[s.label, { color: fg, flexShrink: 1 }]}>{name}</Text>
    </Tap>
  );
}
function Logo() {
  return (
    <Image
      source={require('./icon.png')}
      style={{ width: 40, height: 40, borderRadius: 10 }}
      accessible={false}
    />
  );
}
function Choice({ items, value, change }) {
  return (
    <View style={s.track}>
      {items.map(([id, text, Icon, label]) => (
        <Tap
          key={id}
          name={label || text}
          selected={id === value}
          hit={() => change(id)}
          style={[s.chip, id === value && { backgroundColor: white }]}
        >
          <Icon size={22} color={id === value ? purple : slate} />
          <Text style={[s.label, { fontSize: 16, color: id === value ? purple : slate, flexShrink: 1 }]}>
            {text}
          </Text>
        </Tap>
      ))}
    </View>
  );
}

function Badge({ floating = false }) {
  return (
    <View testID="update-badge" style={[s.dot, floating && { position: 'absolute', top: 0, right: 4 }]} />
  );
}

function Row({ icon: Icon, name, hit, note, badge, danger, link, selected, first, disabled, toggle }) {
  const color = danger ? '#A3234D' : purple;
  const content = (
    <>
      <Icon color={color} size={23} />
      <View style={{ flex: 1, gap: 3 }}>
        <Text style={[s.label, { fontWeight: '600' }, danger && { color }]}>{name}</Text>
        {!!note && <Text style={s.small}>{note}</Text>}
      </View>
    </>
  );
  const style = [s.item, !first && s.separator];
  if (toggle !== undefined)
    return (
      <View style={style}>
        {content}
        <Switch
          accessibilityLabel={name}
          value={toggle}
          onValueChange={hit}
          disabled={disabled}
          trackColor={{ true: purple }}
        />
      </View>
    );
  const More = link ? ArrowUpRight : ChevronRight;
  return (
    <Tap
      name={[name, note, badge && 'opdatering klar'].filter(Boolean).join(', ')}
      selected={selected}
      hit={hit}
      style={style}
      disabled={disabled}
    >
      {content}
      {badge && <Badge />}
      {selected ? (
        <Check size={23} color={purple} />
      ) : (
        selected === undefined && <More color={slate} size={20} />
      )}
    </Tap>
  );
}

function Listen({ a, act }) {
  const { busy, listening, phone } = a;
  const source = phone ? phoneName : 'Blik';
  const captions = listening && a.showCaptions && !a.background;
  const diameter = captions ? (a.logging ? 100 : 138) : 166;
  const Device = phone ? Smartphone : BlikIcon;
  const Icon = listening ? Pause : Play;
  const label = listening ? 'Pause' : busy ? 'Vent lidt …' : 'Start';
  return (
    <View style={s.middle}>
      <Tap name={label} hint={source} disabled={busy} hit={() => act('main')}>
        <LinearGradient
          style={[s.stage, captions && {minHeight:diameter+116, gap:10, paddingVertical:15}]}
          colors={listening ? ['#2C1B4C', '#492585', '#5D27AF'] : ['#321658', '#5F29B3', '#8340D4']}
          start={{ x: 0, y: 0.1 }}
          end={{ x: 1, y: 1 }}
        >
          <View style={[s.row, { gap: 7 }]}>
            <Device size={20} color={white} />
            <Text style={[s.small, { fontSize: 17, color: white }]}>{(busy && a.phase) || source}</Text>
          </View>
          <View
            style={[
              s.center,
              {
                width: diameter,
                height: diameter,
                borderRadius: diameter/2,
                backgroundColor: '#FFFFFF24',
                borderWidth: 1,
                borderColor: '#FFFFFF45',
              },
            ]}
          >
            {[206, 276, 346, 416].map((width) => (
              <View
                key={width}
                pointerEvents="none"
                style={{
                  position: 'absolute',
                  top: (diameter-width)/2 - 1,
                  width,
                  height: width,
                  borderRadius: width / 2,
                  borderColor: '#FFFFFF24',
                  borderWidth: 1,
                }}
              />
            ))}
            <View style={[s.center, { width: 140, height: 140, borderRadius: 70, backgroundColor: white }]}>
              {busy ? (
                <ActivityIndicator size="large" color={purple} />
              ) : (
                <Icon
                  size={51}
                  color={purple}
                  strokeWidth={1.7}
                  style={{ marginLeft: listening ? 0 : 5 }}
                  fill={purple}
                />
              )}
            </View>
          </View>
          <Text style={{ fontWeight: '700', fontSize: 33, letterSpacing: -0.5, color: white }}>{label}</Text>
        </LinearGradient>
      </Tap>
      {captions && (
        <View style={[s.center, {minHeight:128,paddingHorizontal:8}]}>
          {!!a.caption && <Text style={{color:ink,fontSize:23,lineHeight:32,fontWeight:'600',textAlign:'center'}}>{a.caption}</Text>}
        </View>
      )}
    </View>
  );
}

function MarkTV({ a, act }) {
  const [rect, setRect] = React.useState(null);
  const size = React.useRef(null), drag = React.useRef(null);
  const [drawing,setDrawing] = React.useState(false);
  const pixel = e => [e.nativeEvent.locationX,e.nativeEvent.locationY];
  function finish(e, cancel = false) {
    const d = drag.current;
    drag.current = null;
    setDrawing(false);
    if (!d) return;
    const next = cancel ? null : dragRect(d,pixel(e),size.current);
    setRect(usable(next) ? next : d.rect);
  }
  const hint = 'Træk en ramme om tv’et. Træk i hjørnerne for at tilpasse den.';
  return (
    <SafeAreaView style={s.root}>
      <ScrollView contentContainerStyle={s.body} scrollEnabled={!drawing}>
        <View style={s.spread}>
          <Text accessibilityRole="header" style={s.title}>Markér TV</Text>
          <Round icon={Volume2} name="Hør hjælp" hit={()=>act('help',hint)} disabled={a.busy} />
        </View>
        <View style={s.middle}>
          <Text style={[s.label,{textAlign:'center'}]}>{rect ? 'Flyt rammen eller træk i hjørnerne' : 'Træk en ramme om tv’et'}</Text>
          <View
            style={[s.film,{aspectRatio:a.phone ? 1.47 : 16/9,borderRadius:6}]}
            onLayout={e=>{ const {width,height}=e.nativeEvent.layout; size.current=[width,height]; }}
            onStartShouldSetResponder={()=>!a.busy && !!size.current}
            onResponderGrant={e=>{
              drag.current=beginDrag(rect,pixel(e),size.current);
              setDrawing(true);
            }}
            onResponderMove={e=>{if(drag.current) setRect(dragRect(drag.current,pixel(e),size.current));}}
            onResponderRelease={e=>finish(e)}
            onResponderTerminationRequest={()=>false}
            onResponderTerminate={e=>finish(e,true)}
          >
            <Image pointerEvents="none" source={{uri:a.marking.picture || a.picture}}
              style={{width:'100%',height:'100%'}} resizeMode="stretch" />
            {rect && <View pointerEvents="none" style={{
              position:'absolute', left:rect[0]*100+'%', top:rect[1]*100+'%',
              width:rect[2]*100+'%',height:rect[3]*100+'%',
              borderWidth:3,borderColor:white,backgroundColor:'#6726BF22',
            }}>
              {[0,1,2,3].map(i=><View key={i} style={{
                position:'absolute',width:20,height:20,borderRadius:10,borderWidth:3,borderColor:white,
                backgroundColor:purple,...(i<2?{top:-11}:{bottom:-11}),...(i%2?{right:-11}:{left:-11}),
              }} />)}
            </View>}
          </View>
          <Act name="Brug udsnit" icon={Check} disabled={!usable(rect) || a.busy || drawing}
            hit={()=>act('saveMark',rect)} />
          <Act name="Fortryd" light icon={X} disabled={a.busy} hit={()=>act('cancelMark')} />
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

function Preview({ a }) {
  const { status: v, phone, picture, busy } = a;
  const region = v?.rect || [0, 0, 1, 1];
  const frame = {
    left: Math.max(3, Math.min(85, region[0] * 100)) + '%',
    top: Math.max(5, Math.min(85, region[1] * 100)) + '%',
    right: Math.max(3, 100 - (region[0] + region[2]) * 100) + '%',
    bottom: Math.max(5, 100 - (region[1] + region[3]) * 100) + '%',
  };
  return (
    <View style={[s.film, { aspectRatio: phone ? 1.47 : 16 / 9 }]}>
      {!!picture ? (
        <Image
          accessible
          accessibilityLabel="Kameraets billede"
          source={{ uri: picture }}
          style={{ width: '100%', height: '100%' }}
          resizeMode="stretch"
        />
      ) : busy ? (
        <ActivityIndicator color={white} />
      ) : (
        <Camera size={45} color="#BDA6EF" />
      )}
      {!!picture && (
        <View pointerEvents="none" style={{ position: 'absolute', ...frame }}>
          {[0, 1, 2, 3].map((i) => (
            <View
              key={i}
              style={{
                position: 'absolute',
                width: 23,
                height: 23,
                ...(i < 2 ? { top: 0, borderTopWidth: 3 } : { bottom: 0, borderBottomWidth: 3 }),
                ...(i % 2 ? { right: 0, borderRightWidth: 3 } : { left: 0, borderLeftWidth: 3 }),
                borderColor: '#FFF',
              }}
            />
          ))}
        </View>
      )}
      {v?.searching && (
        <View
          style={[
            s.row,
            {
              position: 'absolute',
              backgroundColor: '#241637E8',
              padding: 12,
              borderRadius: 20,
            },
          ]}
        >
          <ActivityIndicator color={white} />
          <Text style={{ color: white }}>Finder dit tv …</Text>
        </View>
      )}
    </View>
  );
}

function ManualButton({ a, act }) {
  const v = a.status;
  if (!v?.awake || v.searching || !(a.phone || v.canMark)) return null;
  return <Act name="Markér selv" icon={Crop} light disabled={a.busy || !a.picture || !v.ready} hit={()=>act('mark')} />;
}

function CameraPage({ a, act, focus = false }) {
  const { status: v, phone, busy } = a;
  const connected = !!v?.awake;
  return (
    <>
      {!focus && (
        <Choice
          items={[
            [true, phoneName, Smartphone],
            [false, 'Blik', BlikIcon, 'Brug Blik som kamera'],
          ]}
          value={phone}
          change={(value) => act('source', value)}
        />
      )}
      <View style={s.middle}>
        <Preview a={a} />
        {a.waiting ? (
          <Act name="Fortryd" icon={X} hit={() => act('cancelWait')} light />
        ) : a.problem ? null : !connected ? (
          <Act
            name={phone ? 'Åbn kamera' : v?.awake === false ? 'Væk Blik' : 'Find Blik'}
            icon={phone ? Camera : Wifi}
            disabled={busy}
            hit={() => act('connect')}
          />
        ) : focus ? (
          <View style={s.group}>
            {v.canFocus ? (
              <>
                <Row
                  name="Autofokus"
                  first
                  icon={Focus}
                  toggle={!!v.auto}
                  disabled={busy || v.searching}
                  hit={(auto) => act('focus', { auto, lens: v.lens })}
                />
                {!v.auto && (
                  <Slider
                    style={{ height: 46 }}
                    accessibilityLabel="Skarphed"
                    minimumValue={0}
                    maximumValue={1}
                    value={v.lens}
                    minimumTrackTintColor={purple}
                    maximumTrackTintColor="#DDD3F5"
                    thumbTintColor={purple}
                    onSlidingComplete={(lens) => act('focus', { auto: false, lens })}
                  />
                )}
              </>
            ) : (
              <Text style={[s.label, { marginVertical: 20 }]}>Automatisk fokus</Text>
            )}
            {!phone && typeof v.flipped === 'boolean' && (
              <Row
                icon={RotateCw}
                name="Vend billedet"
                toggle={v.flipped}
                disabled={busy || v.searching || a.listening}
                hit={(flipped) => act('rotate', flipped)}
              />
            )}
          </View>
        ) : (
          !v.searching && <Act name="Find TV automatisk" icon={ScanLine} disabled={busy} hit={() => act('find')} />
        )}
        {!focus && !a.problem && !a.waiting && <ManualButton a={a} act={act} />}
      </View>
    </>
  );
}

function BlikPage({ a, act }) {
  const { paired, busy, phone, status, shutdownAccepted } = a;
  const connected = !phone && !!status?.awake;
  const asleep = !phone && status?.awake === false;
  const Icon = asleep ? Moon : BlikIcon;
  const [title, label, Button, hit] = !paired
    ? ['Tilslut Blik', 'Scan kode', ScanQrCode, () => act('scan')]
    : connected
      ? ['Forbundet', 'Gå til Lyt', Headphones, () => act('tab', 'listen')]
      : asleep
        ? ['I dvale', 'Væk Blik', Sun, () => act('connectBox')]
        : phone
          ? ['Blik er gemt', 'Brug Blik', BlikIcon, () => act('connectBox')]
          : ['Ikke forbundet', 'Find Blik', Wifi, () => act('connectBox')];
  return (
    <View style={s.middle}>
      <View style={[s.center, s.deviceIcon, { alignSelf: 'center' }]}>
        {busy ? <ActivityIndicator size="large" color={purple} /> : <Icon color={purple} size={88} />}
        {connected && !busy && (
          <View style={[s.center, s.check]}>
            <Check size={23} strokeWidth={3} color={white} />
          </View>
        )}
      </View>
      <Text style={[s.title, { textAlign: 'center', marginBottom: 14 }]}>
        {shutdownAccepted ? 'Blik lukker ned' : busy ? a.phase || 'Forbinder …' : title}
      </Text>
      {!shutdownAccepted && !busy && !a.problem && <Act name={label} hit={hit} icon={Button} />}
    </View>
  );
}

const voiceLabel = (v) => (v.id === 'piper' ? v.name : android ? v.name : v.name + ' · Apple ' + v.quality);

function Sound({ a, act }) {
  const voice = a.voices.find((v) => v.id === a.voiceId) || a.voices[0];
  return (
    <>
      <View style={s.group}>
        <Row first icon={Mic} name="Stemme" note={voiceLabel(voice)} hit={() => act('setting', 'voice')} />
        <Row icon={Captions} name="Vis undertekster" toggle={!!a.showCaptions} hit={v=>act('showCaptions',v)} />
        <Row icon={Volume2} name="Talte beskeder" toggle={a.guidance} hit={() => act('guidance')} />
      </View>
      <View style={[s.card, s.spread]}>
        <Round name="Langsommere" icon={Minus} disabled={a.rate <= 0.7} hit={() => act('speed', -1)} />
        <View style={[s.center, { flexShrink: 1, gap: 4 }]}>
          <Text style={[s.label, { fontWeight: '500' }]}>Tempo</Text>
          <Text accessibilityLiveRegion="polite" style={[s.label, { fontSize: 23 }]}>
            {a.rate.toFixed(1).replace('.', ',')}×
          </Text>
        </View>
        <Round name="Hurtigere" icon={Plus} disabled={a.rate >= 1.8} hit={() => act('speed', 1)} />
      </View>
      {!a.listening && (
        <>
          <Act
            name={a.demo ? 'Stop prøve' : 'Prøv stemmen'}
            icon={a.demo ? Pause : Volume2}
            hit={() => act('demo')}
            disabled={a.busy}
          />
          <Tap
            name="Hør intro"
            hit={() =>
              act(
                'help',
                a.phone
                  ? 'Peg kameraet mod dit tv. Tryk på Start. Lad appen stå åben. Tryk på Pause, når du vil stoppe.'
                  : 'Tænd Blik. Tryk på Start. Jeg vækker kameraet og læser underteksterne op.',
              )
            }
            style={[s.row, { minHeight: 46, justifyContent: 'center' }]}
          >
            <Headphones size={22} color={purple} />
            <Text style={[s.label, { color: purple }]}>Hør intro</Text>
          </Tap>
        </>
      )}
      <View style={s.group}>
        <Row first name="Målinger" icon={AudioLines} hit={() => act('setting', 'measure')} />
      </View>
    </>
  );
}

function VoicePicker({ a, act }) {
  return (
    <>
      <View style={s.group}>
        {a.voices.map((v, i) => (
          <Row
            key={v.id}
            first={i === 0}
            name={voiceLabel(v)}
            icon={AudioLines}
            selected={a.voiceId === v.id}
            hit={() => act('voice', v.id)}
          />
        ))}
      </View>
      <View style={s.spread}>
        <Text style={s.small}>Flere danske stemmer?</Text>
        <Round
          name="Hør om flere stemmer"
          icon={Volume2}
          hit={() =>
            act(
              'help',
              android ? 'Søg efter tekst til tale i telefonens indstillinger. Hent en dansk stemme, og åbn Lyt med igen.' : 'Åbn Indstillinger på din iPhone. Vælg Tilgængelighed, Læs og tal, Stemmer og Dansk. Hent en stemme og gå tilbage til Lyt med.',
            )
          }
        />
      </View>
    </>
  );
}

function Measurements({ a, act }) {
  const { metrics, voices, voiceId } = a;
  const voice = voices.find((v) => v.id === voiceId) || voices[0];
  return (
    <>
      <View style={s.card}>
        <Text selectable style={s.small}>
          {metrics.said || metrics.text || '…'}
        </Text>
        <Text style={s.small}>
          Billede {metrics.frame ?? '–'} ms · {android ? "Tekst" : "Vision"} {metrics.ocr ?? '–'} ms · {voice.name}{' '}
          {metrics.tts ?? '–'} ms
        </Text>
        <Text style={s.small}>Til lyd {metrics.latency ?? '–'} ms</Text>
      </View>
      {a.logging ? (
        <>
          <Act icon={AudioLines} name="Kopiér log" hit={() => act('copyLog')} />
          <Act icon={Trash2} name="Ryd log" hit={() => act('clearLog')} light />
          {!!a.logStatus && (
            <Text accessibilityLiveRegion="polite" style={s.small}>
              {a.logStatus}
            </Text>
          )}
        </>
      ) : (
        <Act icon={AudioLines} name="Start log" hit={() => act('logging')} />
      )}
    </>
  );
}

function DeviceSettings({ a, act }) {
  if (!a.paired) return <BlikPage a={a} act={act} />;
  const v = !a.phone && a.status;
  return (
    <>
      {a.shutdownAccepted ? (
        <Text style={s.label}>Blik lukker ned</Text>
      ) : (
        <View style={s.group}>
          {v ? (
            <>
              {v.awake ? (
                <Row first name="Dvale" icon={Moon} hit={() => act('sleep')} disabled={a.busy} />
              ) : (
                <Row first name="Væk Blik" icon={Sun} hit={() => act('connectBox')} disabled={a.busy} />
              )}
              <Row name="Sluk helt" icon={Power} hit={() => act('shutdown')} danger disabled={a.busy} />
            </>
          ) : (
            <Row first name="Forbind Blik" icon={Wifi} hit={() => act('connectBox')} disabled={a.busy} />
          )}
        </View>
      )}
      <View style={s.group}>
        <Row first name="Scan ny kode" icon={ScanQrCode} hit={() => act('scan')} disabled={a.busy} />
        <Row name="Glem Blik" icon={Unlink} hit={() => act('forget')} danger disabled={a.busy} />
      </View>
    </>
  );
}

function Updates({ a, act }) {
  const { paired, available, installing, status: v, busy, checking, phone } = a;
  const version = (!phone && v?.version) || a.known?.version;
  const step = updateStep(a);
  return (
    <>
      {paired && !!step && (
        <View style={s.card}>
          <Text style={s.label} accessibilityLiveRegion="polite">
            {step}
          </Text>
          {available &&
            !a.listening &&
            !a.demo &&
            !installing &&
            (!phone && v?.ota ? (
              <Act
                name="Opdatér Blik"
                icon={Download}
                hit={() => act('installBlik')}
                disabled={busy || a.waiting || v.searching || checking}
              />
            ) : (
              <Act name="Forbind Blik" icon={Wifi} hit={() => act('connectBox')} disabled={busy} />
            ))}
        </View>
      )}
      <View style={s.group}>
        <View style={s.item}>
          <BookOpen color={purple} size={23} />
          <View style={{ flex: 1, gap: 4 }}>
            <Text style={s.label}>Ordbog{a.dictionary ? ' · ' + a.dictionary : ''}</Text>
            {!!a.wordsNote && <Text style={s.small}>{a.wordsNote}</Text>}
          </View>
        </View>
        {paired && (
          <View style={[s.item, s.separator]}>
            <BlikIcon color={purple} size={23} />
            <View style={{ flex: 1, gap: 4 }}>
              <Text style={s.label}>Blik{version ? ' · ' + version : ''}</Text>
              {!!a.boxNote && <Text style={s.small}>{a.boxNote}</Text>}
            </View>
          </View>
        )}
      </View>
      {!installing && (
        <Act
          name={checking ? 'Tjekker …' : 'Tjek opdateringer'}
          icon={RefreshCw}
          hit={() => act('checkUpdates')}
          disabled={busy || checking}
          light={available}
        />
      )}
    </>
  );
}

function LicenseText({ name, body }) {
  return (
    <View style={s.card}>
      <Text accessibilityRole="header" style={s.label}>{name}</Text>
      {body.trim().split(/\n\s*\n/).map((paragraph, i) => (
        <Text key={i} selectable accessibilityLanguage="en" style={{ fontSize: 16, lineHeight: 24, color: ink }}>
          {paragraph.trim().replace(/\s+/g, ' ')}
        </Text>
      ))}
    </View>
  );
}

function SettingsPage({ a, act }) {
  const go = (page) => () => act('setting', page);
  switch (a.setting) {
    case 'sound':
      return <Sound a={a} act={act} />;
    case 'voice':
      return <VoicePicker a={a} act={act} />;
    case 'measure':
      return <Measurements a={a} act={act} />;
    case 'focus':
      return <CameraPage a={a} act={act} focus />;
    case 'device':
      return <DeviceSettings a={a} act={act} />;
    case 'updates':
      return <Updates a={a} act={act} />;
    case 'licenses':
      return (
        <>
          <View style={s.card}>
            <Text selectable style={s.label}>{licenses.app}</Text>
            <Text selectable style={s.small}>{licenses.espeak}</Text>
            <Text selectable style={{ fontSize: 17, lineHeight: 26, color: ink }}>
              Du må bruge, ændre og dele Lyt med og eSpeak NG efter GNU GPL version 3 eller nyere.
              Programmerne leveres uden garanti i det omfang, loven tillader det.
            </Text>
          </View>
          <View style={s.group}>
            <Row first icon={BookOpen} name="Læs GPL-licensen" hit={go('gpl')} />
            <Row icon={BookOpen} name="Andre licenser" hit={go('notices')} />
            <Row icon={GitBranch} name="Kildekode på GitHub" hit={() => act('sourceCode')} link />
          </View>
        </>
      );
    case 'gpl':
      return <LicenseText name="Lyt med og eSpeak NG" body={licenses.gpl} />;
    case 'notices':
      return licenses.other.map(item => <LicenseText key={item.name} {...item} />);
    case 'privacy':
      return (
        <>
          <View style={s.group}>
            {privacy.map(([title], i) => (
              <Row key={title} first={!i} name={title} icon={ShieldCheck} hit={go(i)} />
            ))}
          </View>
          <Act icon={ExternalLink} name="Privatliv på GitHub" hit={() => act('privacy')} light />
        </>
      );
    default:
      if (Number.isInteger(a.setting)) {
        const [title, body] = privacy[a.setting];
        return (
          <View style={s.card}>
            <Text accessibilityRole="header" style={s.label}>
              {title}
            </Text>
            <Text selectable style={{ fontSize: 17, lineHeight: 26, color: ink }}>
              {body}
            </Text>
            <Act name="Læs op" icon={Volume2} hit={() => act('help', body)} light />
          </View>
        );
      }
      return (
        <>
          <View style={s.group}>
            <Row first icon={AudioLines} name="Oplæsning" hit={go('sound')} />
            <Row icon={Camera} name="Kamera" hit={go('focus')} />
            <Row icon={BlikIcon} name="Blik" hit={go('device')} />
            <Row icon={Download} name="Opdateringer" badge={a.available} hit={go('updates')} />
          </View>
          <View style={s.group}>
            <Row first icon={GitBranch} name="Projekt på GitHub" hit={() => act('project')} link />
            <Row icon={ShieldCheck} name="Privatliv" hit={go('privacy')} />
            <Row icon={BookOpen} name="Licenser" hit={go('licenses')} />
          </View>
        </>
      );
  }
}

const tabs = [
  ['listen', 'Lyt', Headphones],
  ['camera', 'Kamera', Camera],
  ['box', 'Blik', BlikIcon],
  ['settings', 'Indstillinger', Settings],
];
const titles = {
  listen: 'Lyt med',
  camera: 'Kamera',
  box: 'Blik',
  settings: 'Indstillinger',
  sound: 'Oplæsning',
  voice: 'Stemme',
  measure: 'Målinger',
  device: 'Blik',
  focus: 'Kamera',
  updates: 'Opdateringer',
  privacy: 'Privatliv',
  licenses: 'Licenser',
  gpl: 'GNU GPL v3',
  notices: 'Andre licenser',
};

function TabBar({ a, act, bottom }) {
  return (
    <View style={[s.nav, { paddingBottom: Math.max(9, bottom), paddingHorizontal: 4 }]}>
      {tabs.map(([id, title, Icon]) => {
        const current = a.tab === id;
        const badge = id === 'settings' && a.available;
        const color = current ? purple : slate;
        return (
          <Tap
            key={id}
            name={title + (badge ? ', opdatering klar' : '')}
            selected={current}
            hit={() => act('tab', id)}
            disabled={a.busy}
            style={[s.center, { flex: id === 'settings' ? 1.25 : 1, gap: 3 }]}
          >
            <View
              style={[
                s.center,
                { width: 59, height: 32, borderRadius: 18, backgroundColor: current ? lilac : 'transparent' },
              ]}
            >
              <Icon size={23} color={color} strokeWidth={current ? 2.45 : 1.9} />
              {badge && <Badge floating />}
            </View>
            <Text
              adjustsFontSizeToFit
              numberOfLines={1}
              maxFontSizeMultiplier={1.3}
              style={{
                color,
                fontSize: 13,
                fontWeight: current ? '700' : '600',
                textAlign: 'center',
                width: '100%',
              }}
            >
              {title}
            </Text>
          </Tap>
        );
      })}
    </View>
  );
}

export function Screen({ state: a, act, insets }) {
  const { tab, problem, busy, phone, status: v } = a;
  const setting = tab === 'settings' ? a.setting : null;
  const topic = Number.isInteger(setting);
  const title = topic ? 'Privatliv' : titles[setting ?? tab];
  const parent = topic ? 'privacy' : ({
    measure: 'sound', voice: 'sound', gpl: 'licenses', notices: 'licenses',
  }[setting] ?? null);
  const headerHelp = topic && !problem ? privacy[setting][1] : guidance(a);
  const lost = a.recovery?.code === 'lost';
  const [detail, setDetail] = React.useState(false);
  const scroll = React.useRef(null);
  React.useEffect(() => {
    setDetail(false);
    if (problem) scroll.current?.scrollTo({ y: 0, animated: false });
  }, [problem, tab, setting]);
  if (a.marking) return <MarkTV a={a} act={act} />;
  return (
    <SafeAreaView style={s.root} edges={['top', 'left', 'right']}>
      <ScrollView
        ref={scroll}
        key={tab + '-' + setting}
        contentInsetAdjustmentBehavior="never"
        contentContainerStyle={s.body}
        showsVerticalScrollIndicator={false}
      >
        <View style={s.spread}>
          <View style={s.row}>
            {setting != null ? (
              <Round
                icon={ChevronLeft}
                name="Tilbage"
                size={29}
                bg="transparent"
                disabled={busy}
                hit={() => act('setting', parent)}
              />
            ) : (
              <Logo />
            )}
            <Text
              accessibilityRole="header"
              style={[s.title, title.length > 10 && { fontSize: 23, letterSpacing: -0.6 }]}
            >
              {title}
            </Text>
          </View>
          <Round icon={Volume2} name={'Hør hjælp til ' + title} hit={() => act('help', headerHelp)} />
        </View>
        {!!problem && (
          <View style={[s.card, { backgroundColor: '#FFEBD8' }]}>
            <Text accessibilityRole="alert" style={[s.label, { color: '#803C17' }]}>
              {problem}
            </Text>
            <Act
              icon={RefreshCw}
              name={a.recovery?.label || 'Prøv igen'}
              hit={() => act('error')}
              disabled={busy || (a.recovery?.code === 'markFailed' && (!a.picture || !v?.ready))}
            />
            {lost && tab === 'camera' && <ManualButton a={a} act={act} />}
            {lost && (
              <Act
                icon={ScanLine}
                name={!phone && v?.rect ? 'Brug gemt udsnit' : 'Brug hele billedet'}
                hit={() => act('useFrame')}
                light
              />
            )}
            {lost && !phone && v?.rect && v.canFull && (
              <Act icon={Camera} name="Brug hele billedet" hit={() => act('useFrame', 'full')} light />
            )}
            {!!a.recovery?.diagnostic && (
              <>
                <Tap
                  name={detail ? 'Skjul detaljer' : 'Vis detaljer'}
                  hit={() => setDetail(!detail)}
                  style={[s.row, { minHeight: 44 }]}
                >
                  <Text style={s.small}>{detail ? 'Skjul detaljer' : 'Vis detaljer'}</Text>
                </Tap>
                {detail && (
                  <Text selectable style={s.small}>
                    {a.recovery.diagnostic}
                  </Text>
                )}
              </>
            )}
          </View>
        )}
        {tab === 'listen' && <Listen a={a} act={act} />}
        {tab === 'camera' && <CameraPage a={a} act={act} />}
        {tab === 'box' && <BlikPage a={a} act={act} />}
        {tab === 'settings' && <SettingsPage a={a} act={act} />}
      </ScrollView>
      {a.listening && tab !== 'listen' && <Act name="Pause" icon={Pause} hit={() => act('pause')} />}
      {a.helping && <Act name="Stop hjælp" icon={Pause} hit={() => act('stopHelp')} />}
      {a.logging && (
        <Act
          name={a.logText ? 'Stop og slet log med tekst' : 'Stop og slet log'}
          icon={Trash2}
          danger
          hit={() => act('logging')}
        />
      )}
      <TabBar a={a} act={act} bottom={insets.bottom} />
    </SafeAreaView>
  );
}
