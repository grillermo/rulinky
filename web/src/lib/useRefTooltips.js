import { useEffect } from "react"

const DELAY_MS = 1000

// Every element worth naming carries a data-ref ("custom-amount-upper-bound"): the stable name to
// use when talking about it. Hovering one for a second shows that name next to the pointer; the
// attribute is also visible in the browser inspector.
export default function useRefTooltips() {
  useEffect(() => {
    const tip = document.createElement("div")
    tip.setAttribute("data-ref-tooltip", "")
    tip.style.cssText = "position:fixed;z-index:2147483647;display:none;pointer-events:none;padding:2px 8px;border-radius:6px;background:#1B1B1B;color:#F4EFE3;font:12px/1.5 ui-monospace,monospace;box-shadow:0 2px 8px rgba(0,0,0,.3)"
    document.body.appendChild(tip)
    let timer = null
    let current = null

    const hide = () => { clearTimeout(timer); timer = null; current = null; tip.style.display = "none" }
    const onOver = (e) => {
      const el = e.target.closest?.("[data-ref]")
      if (el === current) return
      hide()
      if (!el) return
      current = el
      const { clientX: x, clientY: y } = e
      timer = setTimeout(() => {
        tip.textContent = el.dataset.ref
        tip.style.display = "block"
        tip.style.left = `${Math.min(x + 12, window.innerWidth - tip.offsetWidth - 8)}px`
        tip.style.top = `${Math.min(y + 16, window.innerHeight - tip.offsetHeight - 8)}px`
      }, DELAY_MS)
    }

    document.addEventListener("mouseover", onOver)
    document.addEventListener("mousedown", hide)
    document.addEventListener("scroll", hide, true)
    return () => {
      document.removeEventListener("mouseover", onOver)
      document.removeEventListener("mousedown", hide)
      document.removeEventListener("scroll", hide, true)
      hide()
      tip.remove()
    }
  }, [])
}
