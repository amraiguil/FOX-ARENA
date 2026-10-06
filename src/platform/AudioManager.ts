import type { AudioOptions, CombatEvent } from '../types';

type Bus = 'music'|'effects'|'voice';
const clamp = (value:number):number => Number.isFinite(value) ? Math.min(1,Math.max(0,value)) : 0;
const midi = (note:number):number => 440*Math.pow(2,(note-69)/12);

/** Original procedural score and layered effects; no remote audio or media dependencies. */
export class AudioManager {
  private context:AudioContext|null = null;
  private master:GainNode|null = null;
  private buses:Partial<Record<Bus,GainNode>> = {};
  private noiseBuffer:AudioBuffer|null = null;
  private volumes:AudioOptions = {master:0.75,music:0.34,effects:0.8,voice:0.65};
  private scene:'menu'|'fight' = 'menu';
  private paused = false;
  private hidden = false;
  private disposed = false;
  private timer:ReturnType<typeof setInterval>|null = null;
  private nextStepTime = 0;
  private step = 0;
  private lastAnnouncement = '';
  private lastAnnouncementAt = 0;
  private voiceGeneration=0;private duck=1;
  private active = new Set<AudioScheduledSourceNode>();

  constructor() {
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange',this.onVisibility);
  }

  async unlock():Promise<void> {
    if (this.disposed || typeof window === 'undefined') return;
    try {
      if (!this.context) {
        const Constructor = window.AudioContext || (window as unknown as {webkitAudioContext?:typeof AudioContext}).webkitAudioContext;
        if (!Constructor) return;
        const context = new Constructor({latencyHint:'interactive'});
        this.context = context;
        const compressor = context.createDynamicsCompressor();
        compressor.threshold.value = -12; compressor.knee.value = 16;
        compressor.ratio.value = 4; compressor.attack.value = 0.003; compressor.release.value = 0.15;
        this.master = context.createGain();
        this.master.connect(compressor); compressor.connect(context.destination);
        for (const bus of ['music','effects','voice'] as Bus[]) {
          const gain = context.createGain(); gain.connect(this.master); this.buses[bus]=gain;
        }
        this.noiseBuffer = context.createBuffer(1,context.sampleRate,context.sampleRate);
        const samples = this.noiseBuffer.getChannelData(0);
        let last = 0;
        for (let index=0;index<samples.length;index++) { last = (last+(Math.random()*2-1)*0.3)/1.25; samples[index]=last*2.6; }
        this.applyVolumes();
        this.nextStepTime = context.currentTime+0.07;
        this.timer = setInterval(()=>this.scheduleMusic(),50);
      }
      if (this.context.state === 'suspended') await this.context.resume();
      this.scheduleMusic();
    } catch { /* The game remains fully playable when audio devices are unavailable. */ }
  }

  setVolumes(options:AudioOptions):void {
    this.volumes = {master:clamp(options.master),music:clamp(options.music),effects:clamp(options.effects),voice:clamp(options.voice)};
    this.applyVolumes();
    if (!this.volumes.voice || !this.volumes.master) this.cancelSpeech();
  }
  getVolumes():AudioOptions { return {...this.volumes}; }
  private applyVolumes():void {
    if (!this.context || !this.master) return;
    const time = this.context.currentTime;
    this.master.gain.setTargetAtTime(this.hidden ? 0 : this.volumes.master,time,0.025);
    this.buses.music?.gain.setTargetAtTime(this.paused ? 0 : this.volumes.music*this.duck,time,0.06);
    this.buses.effects?.gain.setTargetAtTime(this.volumes.effects,time,0.02);
    this.buses.voice?.gain.setTargetAtTime(this.volumes.voice,time,0.02);
  }
  setScene(scene:'menu'|'fight'):void {
    if (this.scene === scene) return;
    this.scene = scene; this.step = 0;
    if (this.context) this.nextStepTime = this.context.currentTime+0.1;
  }
  setPaused(value:boolean):void {
    this.paused = value;
    if (this.context) this.nextStepTime = this.context.currentTime+0.1;
    if (value) this.cancelSpeech();
    this.applyVolumes();
  }
  private onVisibility = ():void => {
    this.hidden = document.hidden;
    if (this.hidden) this.cancelSpeech();
    if (this.context) this.nextStepTime = this.context.currentTime+0.1;
    this.applyVolumes();
  };

  private track(source:AudioScheduledSourceNode,stop:number):void {
    this.active.add(source);
    source.onended = () => { this.active.delete(source); source.disconnect(); };
    source.stop(stop);
  }
  private tone(frequency:number,duration:number,volume:number,type:OscillatorType='sine',bus:Bus='effects',delay=0,endFrequency?:number,pan=0):void {
    const context = this.context; const output = this.buses[bus];
    if (!context || !output || this.active.size > 160) return;
    const time = context.currentTime+Math.max(0,delay);
    const source = context.createOscillator();
    source.type = type; source.frequency.setValueAtTime(Math.max(18,frequency),time);
    if (endFrequency !== undefined) source.frequency.exponentialRampToValueAtTime(Math.max(18,endFrequency),time+duration*0.8);
    const gain = context.createGain();
    gain.gain.setValueAtTime(0,time); gain.gain.linearRampToValueAtTime(Math.max(0,volume),time+Math.min(0.008,duration/5));
    gain.gain.exponentialRampToValueAtTime(0.0001,time+duration);
    // The new bass uses a muted resonant filter instead of a bright lead synth.
    let filter:BiquadFilterNode|null=null;
    if(bus==='music'&&type==='sawtooth'){
      filter=context.createBiquadFilter();filter.type='lowpass';filter.Q.value=1.2;
      filter.frequency.setValueAtTime(620,time);filter.frequency.exponentialRampToValueAtTime(110,time+duration);
      source.connect(filter);filter.connect(gain);source.addEventListener('ended',()=>filter?.disconnect());
    }else source.connect(gain);
    if (typeof context.createStereoPanner === 'function') {
      const panner = context.createStereoPanner(); panner.pan.value = Math.max(-1,Math.min(1,pan));
      gain.connect(panner); panner.connect(output);
      source.addEventListener('ended',()=>{ gain.disconnect(); panner.disconnect(); });
    } else { gain.connect(output); source.addEventListener('ended',()=>gain.disconnect()); }
    source.start(time); this.track(source,time+duration+0.02);
  }
  private noise(duration:number,volume:number,frequency=1800,type:BiquadFilterType='bandpass',delay=0,bus:Bus='effects',endFrequency?:number):void {
    const context=this.context; const output=this.buses[bus];
    if (!context || !output || !this.noiseBuffer || this.active.size > 160) return;
    const time=context.currentTime+Math.max(0,delay);
    const source=context.createBufferSource(); source.buffer=this.noiseBuffer;
    const filter=context.createBiquadFilter(); filter.type=type; filter.frequency.setValueAtTime(frequency,time); filter.Q.value=0.8;
    if (endFrequency !== undefined) filter.frequency.exponentialRampToValueAtTime(Math.max(30,endFrequency),time+duration);
    const gain=context.createGain(); gain.gain.setValueAtTime(0,time); gain.gain.linearRampToValueAtTime(volume,time+0.006);
    gain.gain.exponentialRampToValueAtTime(0.0001,time+duration);
    source.connect(filter); filter.connect(gain); gain.connect(output);
    source.addEventListener('ended',()=>{filter.disconnect();gain.disconnect();});
    source.start(time,Math.random()*0.2); this.track(source,time+duration+0.015);
  }

  private scheduleMusic():void {
    const context=this.context;
    if (!context || context.state !== 'running' || this.disposed) return;
    if (this.paused || this.hidden || this.volumes.music === 0 || this.volumes.master === 0) { this.nextStepTime=context.currentTime+0.08; return; }
    const tempo=this.scene==='fight' ? 112 : 72;
    const interval=60/tempo/4;
    if (this.nextStepTime < context.currentTime-0.15) this.nextStepTime=context.currentTime+0.025;
    while (this.nextStepTime < context.currentTime+0.12) {
      this.musicStep(this.step++,Math.max(0,this.nextStepTime-context.currentTime),interval);
      this.nextStepTime+=interval;
      this.step%=128;
    }
  }
  private musicStep(step:number,delay:number,interval:number):void {
    const fight=this.scene==='fight';
    // Industrial / dark electronic: E pedal, sub pulses and metallic percussion.
    // Sparse Phrygian tension replaces the major chord lifts and ascending lead.
    const root=28;
    const within=step%16; const bar=Math.floor(step/16);
    if (step%32===0) {
      this.tone(midi(root+12),interval*30,.047,'triangle','music',delay,undefined,-.25);
      this.tone(midi(root+19),interval*27,.019,'sine','music',delay,undefined,.25);
    }
    if ((fight?[0,6,8,14]:[0,8]).includes(within)) {
      this.tone(105,.27,fight?.34:.17,'sine','music',delay,35);
      this.noise(.024,.045,1300,'lowpass',delay,'music');
    }
    if (within===12 || (fight&&within===4)) {
      this.noise(.115,fight?.15:.06,1900,'bandpass',delay,'music');
      this.tone(145,.11,.08,'triangle','music',delay,76);
    }
    if (fight&&within%2===0) this.noise(within===10?.08:.035,.036,4800,'highpass',delay,'music');
    const pulse=fight?[0,3,6,8,10,14]:[0,6,10];
    if (pulse.includes(within)) {
      const note=root+(within===14&&bar%2?1:0);
      this.tone(midi(note),interval*(within===0?2.5:1.3),fight?.18:.10,'sawtooth','music',delay);
      this.tone(midi(note),interval*1.7,fight?.10:.055,'sine','music',delay);
    }
    if (fight&&[3,11,15].includes(within)&&bar%2===1) {
      for(const ratio of [1,1.47,2.09])this.tone(midi(root+30)*ratio,.065,.016,'sine','music',delay,undefined,within<8?-.4:.4);
      this.noise(.06,.038,3500,'bandpass',delay,'music',1200);
    }
    if (step%64===48) this.tone(midi(root+25),interval*8,.022,'sine','music',delay,undefined,.35);
    if (fight&&step%32===31) this.noise(.22,.055,2100,'bandpass',delay,'music',480);
  }

  ui(kind:'move'|'confirm'|'back'='move'):void {
    if (!this.context || this.hidden) return;
    if (kind==='move') this.tone(610,0.055,0.09,'sine');
    else if (kind==='confirm') { this.tone(520,0.1,0.13,'triangle');this.tone(1040,0.17,0.1,'sine','effects',0.07); }
    else this.tone(400,0.12,0.11,'triangle','effects',0,210);
  }
  onEvents(events:CombatEvent[]):void {
    if (!this.context || this.context.state!=='running' || this.paused || this.hidden) return;
    for (const event of events.slice(0,24)) {
      const strength=Math.min(3,Math.max(1,event.strength || 1));
      const pan=Math.max(-0.65,Math.min(0.65,event.x/13));
      switch(event.type) {
        case 'hit':
          this.tone(130+strength*20,0.09+strength*0.035,0.2+strength*0.045,'sine','effects',0,36,pan);
          this.noise(0.045+strength*0.032,0.22+strength*0.07,1400+strength*550);
          this.tone(72+event.player*16,0.09,0.08,'sawtooth','voice',0.012,47,pan);
          if (strength>=3) this.noise(0.24,0.12,350,'lowpass',0.025);
          break;
        case 'block':
          this.tone(630,0.11,0.12,'triangle','effects',0,280,pan);
          this.tone(940,0.07,0.07,'sine','effects',0,690,pan);
          this.noise(0.055,0.18,3400,'highpass');
          break;
        case 'whiff':this.noise(0.08+strength*0.025,0.09+strength*0.03,2900,'bandpass',0,'effects',500);break;
        case 'projectile':
          this.tone(240,0.28,0.15,'sawtooth','effects',0,780,pan);
          this.noise(0.3,0.13,950,'bandpass',0,'effects',3400);break;
        case 'super':
          this.noise(0.65,0.26,350,'bandpass',0,'effects',8000);
          this.tone(58,0.7,0.32,'sine','effects',0,32);
          for (let note=0;note<6;note++) this.tone(midi(62+note*3),0.3,0.09,'triangle','effects',note*0.055);
          break;
        case 'throw':
          this.noise(0.12,0.3,1600,'bandpass',0,'effects',350);
          this.tone(160,0.23,0.38,'sine','effects',0.055,35,pan);break;
        case 'ko':
          this.tone(88,0.65,0.4,'sine','effects',0,25);
          this.noise(0.48,0.4,2400,'lowpass',0,'effects',220);
          this.tone(110,.55,.14,'triangle','effects',.09,41);
          this.announce(event.text || 'K. O.');break;
        case 'round':
          this.ui('confirm');
          if(event.text) this.announce(event.text);break;
        case 'jump':this.noise(0.11,0.08,1300,'bandpass',0,'effects',2600);break;
        case 'dash':this.noise(0.14,0.1,600,'bandpass',0,'effects',2300);break;
        case 'land':this.noise(0.1,0.11,400,'lowpass');this.tone(70,0.08,0.08,'sine','effects',0,40,pan);break;
        case 'counter':this.tone(1450,0.17,0.16,'triangle','effects',0,530);this.noise(0.075,0.2,4500,'highpass');break;
      }
    }
  }

  announce(text:string):void {
    if (this.disposed || this.paused || this.hidden || !this.context || this.volumes.voice<=0 || this.volumes.master<=0) return;
    const normalized=text.replace(/<[^>]*>/g,'').replace(/[_-]/g,' ').trim().slice(0,100);
    if (!normalized || (normalized===this.lastAnnouncement && Date.now()-this.lastAnnouncementAt<1200)) return;
    this.lastAnnouncement=normalized;this.lastAnnouncementAt=Date.now();
    try {
      if (typeof speechSynthesis==='undefined' || typeof SpeechSynthesisUtterance==='undefined') return;
      this.cancelSpeech();const generation=this.voiceGeneration;
      const utterance=new SpeechSynthesisUtterance(normalized);
      // A restrained female arena caller replaces the previous low male pep voice.
      utterance.lang='en-US';utterance.rate=1.02;utterance.pitch=.94;
      utterance.volume=this.volumes.master*this.volumes.voice;
      const voices=speechSynthesis.getVoices();
      const voice=voices.find(item=>item.lang.startsWith('en')&&/Zira|Samantha|Victoria|Susan|Karen|Hazel|Jenny|Aria|Google US English/i.test(item.name))||voices.find(item=>item.lang.startsWith('en')&&!/David|Daniel|Alex|Mark|Guy/i.test(item.name))||voices.find(item=>item.lang.startsWith('en'));
      if(voice)utterance.voice=voice;
      utterance.onstart=()=>{if(generation===this.voiceGeneration){this.duck=.4;this.applyVolumes();}};
      const finish=()=>{if(generation===this.voiceGeneration){this.duck=1;this.applyVolumes();}};
      utterance.onend=finish;utterance.onerror=finish;
      speechSynthesis.speak(utterance);
    } catch { /* OS voices are optional. */ }
  }
  private cancelSpeech():void {this.voiceGeneration++;this.duck=1;this.applyVolumes();try { if (typeof speechSynthesis!=='undefined') speechSynthesis.cancel(); } catch { /* Optional API. */ } }
  dispose():void {
    if(this.disposed)return;this.disposed=true;
    if(this.timer!==null)clearInterval(this.timer);
    this.cancelSpeech();
    for(const source of this.active) { try{source.stop();source.disconnect();}catch{/* Already ended. */} }
    this.active.clear();
    if(typeof document!=='undefined')document.removeEventListener('visibilitychange',this.onVisibility);
    if(this.context)void this.context.close().catch(()=>{});
    this.context=null;this.noiseBuffer=null;this.buses={};this.master=null;
  }
}
