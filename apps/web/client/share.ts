/** Family page: a button[data-share] opens the phone's share sheet (KakaoTalk, messages) where the browser has one. */
for (const b of document.querySelectorAll<HTMLButtonElement>("button[data-share]")) {
  if (!navigator.share) continue;
  b.hidden = false;
  b.addEventListener("click", () => {
    navigator.share({ title: "베이비로그 가족 초대", text: b.dataset.text, url: b.dataset.share }).catch(() => {}); // closed without sharing
  });
}
