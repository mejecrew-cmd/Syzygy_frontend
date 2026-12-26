(function () {
    "use strict";

    const storageKey = "syzygy.webBilling.v1";
    const callbackKeys = ["syzygyBilling", "billingNonce", "orderId", "amount", "paymentKey", "code", "message"];
    let active = null;
    let sdkPromise = null;

    function read() {
        const value = sessionStorage.getItem(storageKey);
        return value === null ? null : JSON.parse(value);
    }

    function write(checkout) {
        sessionStorage.setItem(storageKey, JSON.stringify(checkout));
    }

    function normalizedAmount(amount) {
        if (typeof amount !== "string" || !/^\d+(\.\d{1,2})?$/.test(amount)) return null;
        const [whole, fraction = ""] = amount.split(".");
        return whole.replace(/^0+(?=\d)/, "") + "." + fraction.padEnd(2, "0");
    }

    function single(params, key) {
        const values = params.getAll(key);
        return values.length === 1 ? values[0] : null;
    }

    // Read the result before loading Unity or any third-party script. Keep the key only within this browser tab.
    function captureRedirect() {
        const url = new URL(location.href);
        const params = url.searchParams;
        if (!params.has("syzygyBilling")) return;
        try {
            const checkout = read();
            const mode = single(params, "syzygyBilling");
            const nonce = single(params, "billingNonce");
            const order = single(params, "orderId");
            const code = single(params, "code");
            const cancelledWithoutOrder = mode === "failure" && code === "PAY_PROCESS_CANCELED" && !params.has("orderId");
            if (!checkout || checkout.nonce !== nonce || (checkout.orderId !== order && !cancelledWithoutOrder) ||
                !["checkout", "requesting"].includes(checkout.phase)) return;

            if (mode === "success") {
                const key = single(params, "paymentKey");
                const amount = normalizedAmount(single(params, "amount"));
                if (key && key.length <= 200 && amount && amount === normalizedAmount(checkout.amount)) {
                    checkout.phase = "authorized";
                    checkout.paymentKey = key;
                } else {
                    checkout.phase = "invalid";
                }
            } else if (mode === "failure") {
                if (!code) return;
                checkout.phase = ["PAY_PROCESS_CANCELED", "USER_CANCEL"].includes(code) ? "cancelled" : "failed";
            } else {
                return;
            }
            write(checkout);
        } catch (error) {
            // No approval can be initiated without the stored original order.
        } finally {
            for (const key of callbackKeys) params.delete(key);
            history.replaceState(history.state, "", url.href);
        }
    }

    captureRedirect();

    function callbackUrl(checkout, mode) {
        const url = new URL(location.href);
        for (const key of callbackKeys) url.searchParams.delete(key);
        url.hash = "";
        url.searchParams.set("syzygyBilling", mode);
        url.searchParams.set("billingNonce", checkout.nonce);
        return url.href;
    }

    function loadSdk() {
        if (window.TossPayments) return Promise.resolve(window.TossPayments);
        if (!sdkPromise) {
            sdkPromise = new Promise((resolve, reject) => {
                const script = document.createElement("script");
                script.src = "https://js.tosspayments.com/v2/standard";
                script.referrerPolicy = "no-referrer";
                script.onload = () => window.TossPayments ? resolve(window.TossPayments) : reject(new Error("SDK unavailable"));
                script.onerror = () => reject(new Error("SDK unavailable"));
                document.head.append(script);
            }).catch(error => {
                sdkPromise = null;
                throw error;
            });
        }
        return sdkPromise;
    }

    function elements() {
        return {
            dialog: document.getElementById("web-billing-dialog"),
            order: document.getElementById("web-billing-order"),
            status: document.getElementById("web-billing-status"),
            methods: document.getElementById("web-billing-methods"),
            agreement: document.getElementById("web-billing-agreement"),
            pay: document.getElementById("web-billing-pay"),
            close: document.getElementById("web-billing-close")
        };
    }

    function setPhase(checkout, phase) {
        const current = read();
        if (!current || current.nonce !== checkout.nonce || current.phase === "authorized")
            throw new Error("Checkout changed");
        current.phase = phase;
        write(current);
    }

    async function closeCheckout(flow) {
        if (active !== flow || flow.sending || flow.closing) return;
        // Once a provider request has started, retain the order even if the user closes the dialog.
        if (!flow.requested) {
            try { setPhase(flow.checkout, "cancelled"); }
            catch (error) { flow.ui.status.textContent = "결제 상태를 저장하지 못했습니다."; return; }
        }
        flow.closing = true;
        flow.ui.pay.disabled = true;
        flow.ui.close.disabled = true;
        // The SDK permits one payment UI and one agreement UI per page.
        if (flow.rendered) await flow.rendered;
        await Promise.allSettled(flow.widgets.map(widget => Promise.resolve().then(() => widget?.destroy())));
        active = null;
        flow.ui.dialog.close();
        document.getElementById("unity-container").inert = false;
    }

    async function prepare(flow, clientKey) {
        const { checkout, ui } = flow;
        try {
            const TossPayments = await loadSdk();
            if (active !== flow || flow.closing) return;
            const sdk = TossPayments(clientKey);
            const amount = { value: Number(checkout.amount), currency: checkout.currency };
            const options = {
                orderId: checkout.orderId,
                orderName: checkout.orderName,
                successUrl: callbackUrl(checkout, "success"),
                failUrl: callbackUrl(checkout, "failure"),
                windowTarget: "self"
            };
            let requestPayment;
            if (clientKey.startsWith("test_gck_")) {
                const widgets = sdk.widgets({ customerKey: TossPayments.ANONYMOUS });
                await widgets.setAmount(amount);
                if (active !== flow || flow.closing) return;
                flow.rendered = Promise.allSettled([
                    widgets.renderPaymentMethods({ selector: "#web-billing-methods", variantKey: checkout.paymentMethodsVariantKey || "DEFAULT" })
                        .then(widget => flow.widgets.push(widget)),
                    widgets.renderAgreement({ selector: "#web-billing-agreement", variantKey: checkout.agreementVariantKey || "AGREEMENT" })
                        .then(widget => flow.widgets.push(widget))
                ]);
                const results = await flow.rendered;
                if (results.some(result => result.status === "rejected")) throw new Error("Widget unavailable");
                requestPayment = () => widgets.requestPayment(options);
            } else {
                const payment = sdk.payment({ customerKey: TossPayments.ANONYMOUS });
                requestPayment = () => payment.requestPayment({ ...options, method: "CARD", amount, card: { flowMode: "DEFAULT" } });
            }
            if (active !== flow || flow.closing) return;
            ui.status.textContent = "테스트 결제입니다. 결제 수단을 확인해 주세요.";
            ui.pay.disabled = false;
            ui.pay.onclick = async () => {
                if (active !== flow || flow.sending || flow.closing) return;
                try {
                    setPhase(checkout, "requesting");
                    flow.requested = true;
                    flow.sending = true;
                    ui.pay.disabled = true;
                    ui.close.disabled = true;
                    ui.status.textContent = "결제창을 여는 중입니다.";
                    await requestPayment();
                    ui.status.textContent = "결제 결과를 기다리고 있습니다.";
                } catch (error) {
                    ui.status.textContent = "결제 상태를 확인해 주세요. 같은 주문을 다시 확인할 수 있습니다.";
                } finally {
                    flow.sending = false;
                    ui.close.disabled = false;
                    // A new request must be an explicit action from the in-game recovery row.
                }
            };
        } catch (error) {
            if (active !== flow || flow.closing) return;
            ui.status.textContent = "결제 SDK를 준비하지 못했습니다. 닫은 후 다시 시도해 주세요.";
        }
    }

    function open(checkout, clientKey) {
        if (active || !/^test_(gck|ck)_[A-Za-z0-9_-]+$/.test(clientKey) ||
            !normalizedAmount(checkout.amount) || Number(checkout.amount) <= 0 ||
            !["KRW", "USD"].includes(checkout.currency) ||
            (checkout.currency !== "KRW" && !clientKey.startsWith("test_gck_"))) return false;
        const ui = elements();
        if (Object.values(ui).some(element => !element)) return false;
        try {
            const current = read();
            if (current && (current.nonce !== checkout.nonce || current.orderId !== checkout.orderId ||
                current.accountId !== checkout.accountId || current.amount !== checkout.amount ||
                current.currency !== checkout.currency || current.productId !== checkout.productId ||
                !["checkout", "requesting"].includes(current.phase))) return false;
            const original = current || checkout;
            if (!["checkout", "requesting"].includes(original.phase)) return false;
            write(original);
            const flow = { checkout: original, ui, requested: original.phase === "requesting", sending: false, closing: false, widgets: [] };
            active = flow;
            ui.order.textContent = original.orderName + " · " + original.amount + " " + original.currency;
            ui.status.textContent = "결제창을 준비 중입니다.";
            ui.methods.replaceChildren();
            ui.agreement.replaceChildren();
            ui.pay.disabled = true;
            ui.pay.onclick = null;
            ui.close.disabled = false;
            ui.close.onclick = () => closeCheckout(flow);
            ui.dialog.oncancel = event => { event.preventDefault(); closeCheckout(flow); };
            ui.dialog.show();
            document.getElementById("unity-container").inert = true;
            prepare(flow, clientKey);
            return true;
        } catch (error) {
            active = null;
            document.getElementById("unity-container").inert = false;
            return false;
        }
    }

    function clear(nonce) {
        try {
            const checkout = read();
            if (!checkout || checkout.nonce !== nonce || active) return false;
            sessionStorage.removeItem(storageKey);
            return true;
        } catch (error) { return false; }
    }

    window.SyzygyBilling = { open, clear };
})();
