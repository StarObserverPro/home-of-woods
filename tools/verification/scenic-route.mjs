// The route catalog uses four slots on phones and eight on desktops.
// Follow the visible pager and stop at the last page if a destination is lost.
export async function selectScenicRoute(dialog, name) {
  const button = label => dialog.getByRole('button', { name: label, exact: true });
  await button('风景').click();
  await dialog.getByRole('button', { name: '风景', exact: true, pressed: true }).waitFor();
  const destination = button(name);
  const next = button('下一页');
  const seen = new Set();
  while (!await destination.count()) {
    if (!await next.count() || !await next.isEnabled()) throw Error('Missing scenic route: ' + name);
    const page = await dialog.locator('.wood-pager span').innerText();
    if (seen.has(page)) throw Error('Route pager did not advance: ' + page);
    seen.add(page);
    await next.click();
    await dialog.locator('.wood-pager').getByText(page, {exact:true}).waitFor({state:'hidden'});
  }
  await destination.click();
  await dialog.getByRole('button', { name, exact: true, pressed: true }).waitFor();
  await button('前往').click();
}
