// Colhido do registry: `@visant/marquee` (modo "boost"), adaptado sem Tailwind
// e para cards. O que entrou aqui e nao existe la: arrasto com inercia
// (GSAP Observer), setas que andam um card e botao de pausa. Se valer para
// outros projetos, levar para o registry primeiro.
//
// Decisoes herdadas do marquee:
// - `ease: "none"` no loop: easing num loop infinito pulsa.
// - A lista e repetida e o track anda UMA copia + um vao (o vao entre as
//   copias que ninguem conta). As copias vao com aria-hidden.
// - A distancia e funcao: `invalidate()` no resize e no fonts.ready remede
//   sem reiniciar o loop.
// - Fora da tela ela para (IntersectionObserver, ao vivo, sem cache).
// - O scroll empurra o ritmo e inverte o sentido; parou de rolar, volta.
import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import gsap from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import { Observer } from 'gsap/Observer'
import { ArrowLeftIcon } from '@phosphor-icons/react/dist/csr/ArrowLeft'
import { ArrowRightIcon } from '@phosphor-icons/react/dist/csr/ArrowRight'
import { PauseIcon } from '@phosphor-icons/react/dist/csr/Pause'
import { PlayIcon } from '@phosphor-icons/react/dist/csr/Play'
import { DUR } from '../lib/motion'

gsap.registerPlugin(ScrollTrigger, Observer)

/** copias da lista: com 4 cards, 3 copias cobrem ate ~4800px de tela */
const COPIES = 4
/** teto do empurrao do scroll: depoimento existe para ser lido */
const BOOST = 2.5
/** quanto do impulso do dedo vira deslize depois de soltar (s) */
const THROW = 0.35

type LoopRailProps = {
  items: ReactNode[]
  label: string
  prevLabel: string
  nextLabel: string
  pauseLabel: string
  playLabel: string
  /** segundos por volta (uma copia da lista) no ritmo base */
  speed?: number
  className?: string
}

export function LoopRail({ items, label, prevLabel, nextLabel, pauseLabel, playLabel, speed = 60, className }: LoopRailProps) {
  const rootRef = useRef<HTMLDivElement>(null)
  const trackRef = useRef<HTMLUListElement>(null)
  const api = useRef<{ step: (dir: -1 | 1) => void; hold: (on: boolean) => void } | null>(null)
  const [held, setHeld] = useState(false)

  useEffect(() => {
    const root = rootRef.current
    const track = trackRef.current
    if (!root || !track) return

    const gapPx = () => parseFloat(getComputedStyle(track).columnGap) || 0
    const lap = () => (track.scrollWidth + gapPx()) / COPIES
    /** px na tela -> segundos no playhead */
    const toTime = (px: number) => (px / lap()) * speed

    const tl = gsap.timeline({
      repeat: -1,
      // loop infinito tambem ao contrario (truque oficial do GSAP)
      onReverseComplete() { this.totalTime(this.rawTime() + this.duration() * 10) },
    })
    tl.fromTo(track, { x: 0 }, { x: () => -lap(), duration: speed, ease: 'none' })
    // folga para arrastar para tras sem bater no zero
    tl.totalTime(speed * 1000)

    const remeasure = () => gsap.getTweensOf(track).forEach((t) => t.invalidate())
    const ro = new ResizeObserver(remeasure)
    ro.observe(track)
    document.fonts?.ready.then(remeasure).catch(() => {})

    let hovering = false
    let onscreen = true
    let busy = false // arrasto ou deslize em curso
    let userHold = false
    const sync = () => tl.paused(hovering || !onscreen || busy || userHold || document.hidden)

    const io = new IntersectionObserver(([e]) => { if (e) { onscreen = e.isIntersecting; sync() } })
    io.observe(root)
    document.addEventListener('visibilitychange', sync)

    // hover so com mouse: no toque o pointerenter viria junto com o dedo
    const enter = (e: PointerEvent) => { if (e.pointerType === 'mouse') { hovering = true; sync() } }
    const leave = () => { hovering = false; sync() }
    track.addEventListener('pointerenter', enter)
    track.addEventListener('pointerleave', leave)

    let glide: gsap.core.Tween | null = null
    const glideTo = (time: number, duration: number, ease: string) => {
      glide?.kill()
      busy = true
      sync()
      glide = gsap.to(tl, {
        totalTime: time, duration, ease,
        onComplete: () => { busy = false; glide = null; sync() },
      })
    }

    // arrasto: o dedo e o playhead; ao soltar, o impulso desliza e assenta
    const drag = Observer.create({
      target: track,
      type: 'touch,pointer',
      dragMinimum: 4,
      lockAxis: true,
      onPress: () => { glide?.kill(); glide = null; busy = true; sync() },
      onDrag: (self) => { if (self.axis !== 'y') tl.totalTime(tl.totalTime() - toTime(self.deltaX)) },
      onRelease: (self) => {
        const v = self.axis === 'y' ? 0 : self.velocityX
        if (Math.abs(v) < 40) { busy = false; sync(); return }
        glideTo(tl.totalTime() - toTime(v * THROW), DUR.reveal, 'power3.out')
      },
    })

    // scroll da pagina empurra o ritmo (Lenis e ScrollTrigger dividem o frame)
    let sign = 1
    let settle = 0
    const toScale = gsap.quickTo(tl, 'timeScale', { duration: DUR.push, ease: 'power2.out' })
    const st = ScrollTrigger.create({
      trigger: root,
      start: 'top bottom+=100%',
      end: 'bottom top-=100%',
      onUpdate: (self) => {
        if (tl.paused()) return
        const v = self.getVelocity()
        if (!v) return
        sign = v > 0 ? 1 : -1
        toScale(sign * gsap.utils.clamp(1, BOOST, 1 + Math.abs(v) / 1400))
        clearTimeout(settle)
        settle = window.setTimeout(() => toScale(sign), 180)
      },
    })

    api.current = {
      step: (dir) => {
        const card = track.firstElementChild as HTMLElement | null
        if (!card) return
        // parte do alvo do deslize em curso: cliques seguidos somam cards
        const from = glide ? (glide.vars.totalTime as number) : tl.totalTime()
        glideTo(from + dir * toTime(card.offsetWidth + gapPx()), DUR.follow, 'power3.inOut')
      },
      hold: (on) => { userHold = on; sync() },
    }

    return () => {
      clearTimeout(settle)
      ro.disconnect()
      io.disconnect()
      document.removeEventListener('visibilitychange', sync)
      track.removeEventListener('pointerenter', enter)
      track.removeEventListener('pointerleave', leave)
      drag.kill()
      st.kill()
      glide?.kill()
      tl.kill()
      gsap.set(track, { clearProps: 'transform' })
      api.current = null
    }
  }, [speed, items.length])

  const toggle = () => setHeld((h) => { api.current?.hold(!h); return !h })

  return (
    <div className={`loop${className ? ` ${className}` : ''}`} role="region" aria-roledescription="carrossel" aria-label={label}>
      <div className="loop__viewport" ref={rootRef}>
        <ul className="loop__track" ref={trackRef}>
          {Array.from({ length: COPIES }, (_, copy) =>
            items.map((item, i) => (
              <li key={`${copy}-${i}`} className="loop__item" aria-hidden={copy > 0 || undefined}>
                {item}
              </li>
            )),
          )}
        </ul>
      </div>
      <div className="loop__controls">
        <button type="button" className="rail__arrow loop__arrow" aria-label={prevLabel} onClick={() => api.current?.step(-1)}>
          <ArrowLeftIcon aria-hidden="true" />
        </button>
        <button type="button" className="rail__arrow loop__arrow" aria-label={nextLabel} onClick={() => api.current?.step(1)}>
          <ArrowRightIcon aria-hidden="true" />
        </button>
        <button type="button" className="rail__arrow" aria-label={held ? playLabel : pauseLabel} aria-pressed={held} onClick={toggle}>
          {held ? <PlayIcon aria-hidden="true" weight="fill" /> : <PauseIcon aria-hidden="true" weight="fill" />}
        </button>
      </div>
    </div>
  )
}
