/* Local DOM helpers. Keep all decisions limited to visible meeting controls. */
(function (root) {
  'use strict';

  const BUTTON_SELECTOR = 'button, [role="button"]';
  const ADMIT = new Set([
    'admit', 'admit to call', 'admit to meeting', 'bring in', 'allow', 'cho phep',
    'cho phep tham gia', 'cho vao', 'chap nhan'
  ]);
  const ADMIT_ALL = new Set([
    'admit all', 'allow all', 'admit everyone', 'bring everyone in', 'cho phep tat ca',
    'cho tat ca vao', 'cho vao tat ca', 'chap nhan tat ca',
    'cho phep tat ca tham gia', 'cho phep tat ca moi nguoi tham gia',
    'chap nhan cho moi nguoi tham gia'
  ]);
  const VIEW_REQUESTS = new Set([
    'view all', 'view requests', 'view all requests', 'review requests',
    'xem tat ca', 'xem yeu cau', 'xem tat ca yeu cau'
  ]);
  const STAY = new Set([
    'stay in the call', 'stay in call', 'stay on the call', 'stay in meeting',
    'stay in the meeting', 'stay', 'remain in call', 'remain in the call',
    'o lai cuoc goi', 'o lai trong cuoc goi', 'tiep tuc cuoc goi',
    'tiep tuc tham gia cuoc goi', 'tiep tuc o lai cuoc goi',
    'o lai cuoc hop', 'o lai trong cuoc hop', 'o lai'
  ]);
  const LEAVE = /^(?:leave (?:the )?(?:call|meeting)|roi (?:khoi )?(?:cuoc goi|cuoc hop))(?:\s*\([^)]*\))?$/;
  const JOIN_CONTEXT = /(?:want(?:s)? to join|asking to join|asked to join|request(?:s|ed|ing) to join|join(?:ing)? requests?|waiting to join|waiting room|people (?:are )?waiting|pending requests?|muon tham gia|muon vao|xin tham gia|xin vao|yeu cau tham gia|yeu cau vao|dang cho tham gia|dang cho duoc|cho duoc tham gia|cho tham gia|phong cho)/;
  const ADMIT_CONFIRMATION = /(?:admit (?:all|everyone|these people|the following)|bring everyone in|allow (?:all|everyone|these people) to join|cho phep (?:tat ca|nhung nguoi|cac thanh vien).*(?:tham gia|vao)|chap nhan tat ca.*(?:tham gia|vao)|chap nhan cho moi nguoi tham gia)/;
  const SOLO_CONTEXT = /(?:are you still there|still there\?|only (?:one|person|participant).*call|only (?:one|person|participant).*meeting|no one else.*(?:call|meeting)|leave (?:the |this )?(?:empty )?call|you(?:'re| are) (?:the )?only one|ban (?:van |co )?(?:con )?o do|van o do|ban la nguoi duy nhat|chi (?:co |con )?(?:mot minh )?ban|chi co mot nguoi|khong co ai khac|cuoc goi khong co ai|cuoc goi trong)/;

  function normalizeText(value) {
    return String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/đ/g, 'd').replace(/Đ/g, 'D').replace(/[’‘]/g, "'")
      .replace(/\s+/g, ' ').trim().toLowerCase();
  }

  function getButtonLabels(button) {
    const accessibleText = button.cloneNode(true);
    for (const icon of accessibleText.querySelectorAll(
      '[aria-hidden="true"], [hidden], .google-material-icons, .material-icons, .material-symbols-outlined'
    )) icon.remove();
    const labels = [
      button.getAttribute('aria-label'), button.getAttribute('data-tooltip'),
      button.getAttribute('title'), accessibleText.textContent, button.innerText, button.textContent
    ];
    const labelledBy = button.getAttribute('aria-labelledby');
    if (labelledBy && button.ownerDocument) {
      labels.push(labelledBy.split(/\s+/).map(id => {
        const node = button.ownerDocument.getElementById(id);
        return node ? node.textContent : '';
      }).join(' '));
    }
    return [...new Set(labels.filter(Boolean).map(normalizeText).filter(Boolean))];
  }

  function isRendered(element) {
    if (!element || !element.isConnected || element.hidden || element.closest('[hidden]')) return false;
    const view = element.ownerDocument && element.ownerDocument.defaultView;
    if (!view) return false;
    const style = view.getComputedStyle(element);
    if (style.display === 'none' || style.visibility === 'hidden' ||
        style.visibility === 'collapse' || style.opacity === '0') return false;
    return element.getClientRects().length > 0;
  }

  function isVisible(element) {
    return isRendered(element) && !element.closest('[inert], [aria-hidden="true"]');
  }

  function usableButtons(document) {
    return Array.from(document.querySelectorAll(BUTTON_SELECTOR)).filter(button =>
      !button.disabled && button.getAttribute('aria-disabled') !== 'true' && isVisible(button));
  }

  function isInCall(document) {
    // Dialogs can aria-hide or inert the toolbar. A rendered leave control still
    // establishes an existing call; only the actual target must be interactive.
    return Array.from(document.querySelectorAll(BUTTON_SELECTOR)).some(button =>
      isRendered(button) && isLeaveControl(button));
  }

  function isLeaveControl(button) {
    return getButtonLabels(button).some(label => LEAVE.test(label) || label === 'call_end');
  }

  function nearbyContext(button, pattern, excludeButtons) {
    let node = button.parentElement;
    // The page body can contain unrelated chat and settings. Never use it as evidence.
    for (let depth = 0; node && depth < 11; depth += 1, node = node.parentElement) {
      if (node.matches('body, html, main, [role="main"]')) break;
      // Crossing into the meeting shell would mix chat/settings text with a
      // different action. The request panel never contains the call toolbar.
      const insideDialog = node.closest('[role="dialog"], [role="alertdialog"]');
      if (!insideDialog && Array.from(node.querySelectorAll(BUTTON_SELECTOR)).some(isLeaveControl)) break;
      let contextNode = node;
      if (excludeButtons) {
        contextNode = node.cloneNode(true);
        for (const control of contextNode.querySelectorAll(BUTTON_SELECTOR)) control.remove();
      }
      const text = normalizeText(contextNode.innerText || contextNode.textContent);
      if (text.length <= 16000 && pattern.test(text)) return node;
      // Keep evidence within its semantic panel, including unrelated settings.
      if (node.matches('section, aside, nav, [role="region"], [role="tabpanel"], [role="menu"], [role="dialog"], [role="alertdialog"]')) break;
    }
    return null;
  }

  function findAdmissionAction(document, canClick) {
    if (!isInCall(document)) return null;
    const choices = [];
    for (const button of usableButtons(document)) {
      if (canClick && !canClick(button)) continue;
      const labels = getButtonLabels(button);
      const allLabel = labels.find(label => ADMIT_ALL.has(label));
      const oneLabel = labels.find(label => ADMIT.has(label));
      const viewLabel = labels.find(label => VIEW_REQUESTS.has(label));
      if (!allLabel && !oneLabel && !viewLabel) continue;
      const hasRequest = nearbyContext(button, JOIN_CONTEXT);
      const hasConfirmation = (allLabel || oneLabel) && nearbyContext(button, ADMIT_CONFIRMATION, true);
      if (!hasRequest && !hasConfirmation) continue;
      if (allLabel) choices.push({ button, label: allLabel, kind: 'admit-all', priority: 0 });
      else if (oneLabel) choices.push({ button, label: oneLabel, kind: 'admit', priority: 1 });
      else choices.push({ button, label: viewLabel, kind: 'view-requests', priority: 2 });
    }
    choices.sort((a, b) => a.priority - b.priority);
    return choices[0] || null;
  }

  function findStayInCallAction(document, canClick) {
    if (!isInCall(document)) return null;
    for (const button of usableButtons(document)) {
      if (canClick && !canClick(button)) continue;
      const label = getButtonLabels(button).find(text => STAY.has(text));
      if (label && nearbyContext(button, SOLO_CONTEXT)) {
        return { button, label, kind: 'stay-in-call' };
      }
    }
    return null;
  }

  const api = Object.freeze({
    normalizeText, getButtonLabels, isVisible, isInCall,
    findAdmissionAction, findStayInCallAction
  });
  root.MeetAdmission = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
