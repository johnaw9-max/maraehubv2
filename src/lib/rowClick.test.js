import { openOnClick } from './rowClick';

function make() {
  const card = document.createElement('div');
  card.innerHTML = '<span class="text">name</span><button class="btn"><i class="icon"></i></button><a class="lnk">x</a><select class="sel"><option>a</option></select>';
  return card;
}
const fire = (card, el) => { let hits = 0; const h = openOnClick(() => { hits++; }); h({ target: el, currentTarget: card }); return hits; };

describe('openOnClick', () => {
  it('opens when the item itself or plain text is clicked', () => {
    const card = make();
    expect(fire(card, card)).toBe(1);
    expect(fire(card, card.querySelector('.text'))).toBe(1);
  });
  it('does nothing when a button, its icon, a link or a picker is clicked', () => {
    const card = make();
    expect(fire(card, card.querySelector('.btn'))).toBe(0);
    expect(fire(card, card.querySelector('.icon'))).toBe(0);
    expect(fire(card, card.querySelector('.lnk'))).toBe(0);
    expect(fire(card, card.querySelector('.sel'))).toBe(0);
  });
  it('an interactive parent OUTSIDE the item does not block it', () => {
    const outer = document.createElement('label'); const card = make(); outer.appendChild(card);
    expect(fire(card, card.querySelector('.text'))).toBe(1);
  });
});
