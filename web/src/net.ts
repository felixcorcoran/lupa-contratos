/**
 * Red empresa–órgano en dos columnas: a la izquierda, los vecinos directos de
 * la ficha (sus órganos, o sus proveedores); a la derecha, los de segundo grado
 * (otras empresas que ganan en esos órganos, u otros órganos que contratan a
 * esos proveedores). Las columnas son listas HTML de enlaces, legibles sin las
 * líneas; el SVG del medio solo dibuja las uniones y se oculta en móvil, donde
 * cada elemento de la derecha dice con qué números de la izquierda se une.
 */

export type NetNode = { label: string; href: string; meta: string };
export type NetRight = NetNode & { links: number[] };

const esc = (v: unknown) => String(v ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** Ordena la columna derecha por la posición media de sus uniones: menos cruces. */
export function orderRight(right: NetRight[]): NetRight[] {
	const center = (r: NetRight) => r.links.reduce((a, b) => a + b, 0) / r.links.length;
	return [...right].sort((a, b) => center(a) - center(b));
}

export function netHtml(
	left: NetNode[],
	right: NetRight[],
	text: { left: string; right: string; caption: string; linksLabel: (list: string, count: number) => string },
): string {
	return `
	<figure class="net" data-net>
		<div class="net-cols">
			<div class="net-col">
				<h3>${esc(text.left)}</h3>
				<ol class="net-left">${left
					.map(
						(n, i) => `<li data-i="${i}"><span class="net-num" aria-hidden="true">${i + 1}</span><a href="${esc(n.href)}">${esc(n.label)}</a><span class="meta">${esc(n.meta)}</span></li>`,
					)
					.join('')}</ol>
			</div>
			<svg class="net-lines" aria-hidden="true" focusable="false"></svg>
			<div class="net-col">
				<h3>${esc(text.right)}</h3>
				<ol class="net-right">${right
					.map(
						(n) => `<li data-links="${n.links.join(' ')}"><a href="${esc(n.href)}">${esc(n.label)}</a><span class="meta">${esc(n.meta)}</span><span class="net-with">${esc(text.linksLabel(n.links.map((i) => i + 1).join(', '), n.links.length))}</span></li>`,
					)
					.join('')}</ol>
			</div>
		</div>
		<figcaption class="note">${esc(text.caption)}</figcaption>
	</figure>`;
}

/** Dibuja las uniones y engancha el resaltado al pasar el ratón o el foco. */
export function drawNet(root: HTMLElement): void {
	const svg = root.querySelector<SVGSVGElement>('.net-lines');
	if (!svg) return;
	const lefts = [...root.querySelectorAll<HTMLElement>('.net-left li')];
	const rights = [...root.querySelectorAll<HTMLElement>('.net-right li')];
	const links = rights.map((li) => (li.dataset.links ?? '').split(' ').filter(Boolean).map(Number));

	const draw = () => {
		const box = svg.getBoundingClientRect();
		if (!box.width) return; // oculto (móvil)
		svg.setAttribute('viewBox', `0 0 ${box.width} ${box.height}`);
		const mid = (el: HTMLElement) => {
			const r = el.getBoundingClientRect();
			return r.top + r.height / 2 - box.top;
		};
		const w = box.width;
		svg.innerHTML = rights
			.flatMap((li, j) =>
				links[j].map((i) => {
					const y1 = mid(lefts[i]);
					const y2 = mid(li);
					return `<path data-l="${i}" data-r="${j}" d="M0 ${y1.toFixed(1)} C${(w / 2).toFixed(1)} ${y1.toFixed(1)} ${(w / 2).toFixed(1)} ${y2.toFixed(1)} ${w} ${y2.toFixed(1)}"/>`;
				}),
			)
			.join('');
	};

	const highlight = (side: 'l' | 'r' | null, index = -1) => {
		root.classList.toggle('on', side !== null);
		const litLeft = new Set<number>();
		const litRight = new Set<number>();
		if (side === 'l') {
			litLeft.add(index);
			links.forEach((l, j) => l.includes(index) && litRight.add(j));
		} else if (side === 'r') {
			litRight.add(index);
			links[index].forEach((i) => litLeft.add(i));
		}
		lefts.forEach((li, i) => li.classList.toggle('hi', litLeft.has(i)));
		rights.forEach((li, j) => li.classList.toggle('hi', litRight.has(j)));
		svg.querySelectorAll<SVGPathElement>('path').forEach((p) => {
			const l = Number(p.dataset.l);
			const r = Number(p.dataset.r);
			p.classList.toggle('hi', side === 'l' ? l === index : side === 'r' ? r === index : false);
		});
	};

	lefts.forEach((li, i) => {
		li.addEventListener('mouseenter', () => highlight('l', i));
		li.addEventListener('focusin', () => highlight('l', i));
	});
	rights.forEach((li, j) => {
		li.addEventListener('mouseenter', () => highlight('r', j));
		li.addEventListener('focusin', () => highlight('r', j));
	});
	root.addEventListener('mouseleave', () => highlight(null));
	root.addEventListener('focusout', (ev) => {
		if (!root.contains(ev.relatedTarget as Node | null)) highlight(null);
	});

	draw();
	new ResizeObserver(draw).observe(root);
	document.fonts?.ready.then(draw);
}
