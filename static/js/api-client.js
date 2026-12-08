(function createApiClient(global) {
    "use strict";

    const TOKEN_KEY = "pkru_access_token";

    class ApiError extends Error {
        constructor(status, detail) {
            const safeDetail = detail && typeof detail === "object" ? detail : {};
            super(typeof safeDetail.message === "string" ? safeDetail.message : "The request could not be completed.");
            this.name = "ApiError";
            this.status = status;
            this.code = typeof safeDetail.code === "string" ? safeDetail.code : "HTTP_ERROR";
            this.correlationId = typeof safeDetail.correlation_id === "string" ? safeDetail.correlation_id : null;
        }
    }

    function token() {
        return global.localStorage.getItem(TOKEN_KEY);
    }

    function setToken(value) {
        global.localStorage.setItem(TOKEN_KEY, value);
    }

    function clearToken() {
        global.localStorage.removeItem(TOKEN_KEY);
    }

    async function requestOnce(path, options) {
        const config = Object.assign({ auth: true, responseType: "json" }, options || {});
        const headers = new Headers(config.headers || {});
        let body = config.body;

        if (config.auth) {
            const accessToken = token();
            if (accessToken) {
                headers.set("Authorization", `Bearer ${accessToken}`);
            }
        }

        const isNativeBody = body instanceof FormData || body instanceof URLSearchParams || body instanceof Blob || typeof body === "string";
        if (body !== undefined && body !== null && !isNativeBody) {
            headers.set("Content-Type", "application/json");
            body = JSON.stringify(body);
        }

        const response = await global.fetch(path, {
            method: config.method || "GET",
            headers,
            body,
            signal: config.signal,
        });

        if (!response.ok) {
            let payload = null;
            try {
                payload = await response.json();
            } catch (_error) {
                payload = null;
            }
            const detail = payload && payload.error ? payload.error : {
                code: "HTTP_ERROR",
                message: "The request could not be completed.",
            };
            if (response.status === 401 && config.auth) {
                clearToken();
            }
            throw new ApiError(response.status, detail);
        }

        if (config.responseType === "blob") {
            return response.blob();
        }
        if (config.responseType === "text") {
            return response.text();
        }
        if (config.responseType === "response") {
            return response;
        }
        if (response.status === 204) {
            return null;
        }
        return response.json();
    }

    // Keep each generation request short; never retry creation/upload POSTs.
    const processing = new Map();
    function request(path, options) {
        if (!/^\/batches\/\d+\/process$/.test(path) || options?.method !== "POST") {
            return requestOnce(path, options);
        }
        if (processing.has(path)) return processing.get(path);
        const job = (async () => {
            let failures = 0;
            let completed = 0;
            for (;;) {
                let batch;
                try {
                    batch = await requestOnce(`${path}?chunk_size=5&compact=true`, options);
                    failures = 0;
                } catch (error) {
                    if (error.status && ![408, 502, 503, 504].includes(error.status)) throw error;
                    if (++failures > 3) throw new ApiError(503, {
                        code: "BATCH_CONNECTION_LOST",
                        message: "การเชื่อมต่อขาด งานที่สำเร็จแล้วถูกบันทึกไว้ กรุณาเปิดชุดงานเดิมในประวัติ ห้ามสร้างชุดใหม่ซ้ำ",
                    });
                    await new Promise(resolve => global.setTimeout(resolve, 2000 * failures));
                    batch = await requestOnce(path.replace(/\/process$/, ""));
                }
                if (!["validated", "processing"].includes(batch.status)) {
                    return batch.rows ? batch : requestOnce(path.replace(/\/process$/, ""));
                }
                const nextCompleted = Number(batch.success_count || 0) + Number(batch.failure_count || 0);
                if (nextCompleted <= completed) {
                    await new Promise(resolve => global.setTimeout(resolve, 2000));
                }
                completed = nextCompleted;
            }
        })().finally(() => processing.delete(path));
        processing.set(path, job);
        return job;
    }
    async function login(username, password) {
        const body = new URLSearchParams();
        body.set("username", username);
        body.set("password", password);
        const result = await request("/login", {
            method: "POST",
            body,
            auth: false,
        });
        setToken(result.access_token);
        return result;
    }

    async function download(path, filename) {
        const blob = await request(path, { responseType: "blob" });
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = filename;
        document.body.appendChild(link);
        link.click();
        link.remove();
        global.setTimeout(() => URL.revokeObjectURL(url), 1000);
    }

    global.api = Object.freeze({
        ApiError,
        clearToken,
        download,
        login,
        request,
        token,
    });
})(window);
