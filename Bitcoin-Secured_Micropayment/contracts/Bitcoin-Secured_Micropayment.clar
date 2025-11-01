;; Bitcoin-Secured Micropayment Streaming Contract
;; Enables continuous payment streams with Bitcoin collateral
;; Uses manual timestamp management (no block-height or get-block-info)

;; Constants
(define-constant contract-owner tx-sender)
(define-constant err-owner-only (err u100))
(define-constant err-not-found (err u101))
(define-constant err-unauthorized (err u102))
(define-constant err-insufficient-balance (err u103))
(define-constant err-stream-active (err u104))
(define-constant err-stream-inactive (err u105))
(define-constant err-invalid-params (err u106))
(define-constant err-already-withdrawn (err u107))
(define-constant err-insufficient-collateral (err u108))
(define-constant err-invalid-timestamp (err u109))

;; Minimum collateral ratio (150% in basis points)
(define-constant min-collateral-ratio u15000)
(define-constant basis-points u10000)

;; Data Variables
(define-data-var stream-nonce uint u0)

;; Data Maps
(define-map streams
    uint
    {
        sender: principal,
        recipient: principal,
        rate-per-second: uint,
        total-amount: uint,
        start-time: uint,
        end-time: uint,
        last-withdrawal: uint,
        withdrawn-amount: uint,
        btc-collateral: uint,
        is-active: bool,
        can-cancel: bool
    }
)

(define-map user-balances
    principal
    {
        stx-balance: uint,
        btc-collateral: uint
    }
)

;; Private Functions
(define-private (get-user-balance (user principal))
    (default-to 
        {stx-balance: u0, btc-collateral: u0}
        (map-get? user-balances user)
    )
)

(define-private (calculate-withdrawable-amount 
    (rate-per-second uint)
    (last-withdrawal uint)
    (current-time uint)
    (withdrawn-amount uint)
    (total-amount uint)
    (end-time uint))
    (let
        (
            (effective-end (if (< end-time current-time) end-time current-time))
            (time-elapsed (if (>= effective-end last-withdrawal)
                (- effective-end last-withdrawal)
                u0))
            (calculated-amount (* time-elapsed rate-per-second))
            (remaining-amount (if (>= total-amount withdrawn-amount)
                (- total-amount withdrawn-amount)
                u0))
        )
        (if (<= calculated-amount remaining-amount)
            calculated-amount
            remaining-amount
        )
    )
)

;; Public Functions

;; Deposit STX to user balance
(define-public (deposit-stx (amount uint))
    (let
        (
            (user-balance (get-user-balance tx-sender))
            (new-balance (+ (get stx-balance user-balance) amount))
        )
        (try! (stx-transfer? amount tx-sender (as-contract tx-sender)))
        (map-set user-balances tx-sender
            (merge user-balance {stx-balance: new-balance})
        )
        (ok new-balance)
    )
)

;; Deposit BTC collateral (simulated with STX for this example)
(define-public (deposit-btc-collateral (amount uint))
    (let
        (
            (user-balance (get-user-balance tx-sender))
            (new-collateral (+ (get btc-collateral user-balance) amount))
        )
        (try! (stx-transfer? amount tx-sender (as-contract tx-sender)))
        (map-set user-balances tx-sender
            (merge user-balance {btc-collateral: new-collateral})
        )
        (ok new-collateral)
    )
)

;; Create a new payment stream
(define-public (create-stream 
    (recipient principal)
    (rate-per-second uint)
    (duration uint)
    (btc-collateral-amount uint)
    (can-cancel bool)
    (start-timestamp uint))
    (let
        (
            (stream-id (var-get stream-nonce))
            (total-amount (* rate-per-second duration))
            (sender-balance (get-user-balance tx-sender))
            (required-collateral (/ (* total-amount min-collateral-ratio) basis-points))
            (end-timestamp (+ start-timestamp duration))
        )
        ;; Validations
        (asserts! (> rate-per-second u0) err-invalid-params)
        (asserts! (> duration u0) err-invalid-params)
        (asserts! (> start-timestamp u0) err-invalid-timestamp)
        (asserts! (>= (get stx-balance sender-balance) total-amount) err-insufficient-balance)
        (asserts! (>= btc-collateral-amount required-collateral) err-insufficient-collateral)
        (asserts! (>= (get btc-collateral sender-balance) btc-collateral-amount) err-insufficient-balance)
        
        ;; Deduct from sender balance
        (map-set user-balances tx-sender
            {
                stx-balance: (- (get stx-balance sender-balance) total-amount),
                btc-collateral: (- (get btc-collateral sender-balance) btc-collateral-amount)
            }
        )
        
        ;; Create stream
        (map-set streams stream-id
            {
                sender: tx-sender,
                recipient: recipient,
                rate-per-second: rate-per-second,
                total-amount: total-amount,
                start-time: start-timestamp,
                end-time: end-timestamp,
                last-withdrawal: start-timestamp,
                withdrawn-amount: u0,
                btc-collateral: btc-collateral-amount,
                is-active: true,
                can-cancel: can-cancel
            }
        )
        
        (var-set stream-nonce (+ stream-id u1))
        (ok stream-id)
    )
)

;; Withdraw from stream
(define-public (withdraw-from-stream (stream-id uint) (current-timestamp uint))
    (let
        (
            (stream-data (unwrap! (map-get? streams stream-id) err-not-found))
            (withdrawable-amount (calculate-withdrawable-amount
                (get rate-per-second stream-data)
                (get last-withdrawal stream-data)
                current-timestamp
                (get withdrawn-amount stream-data)
                (get total-amount stream-data)
                (get end-time stream-data)))
            (recipient-balance (get-user-balance (get recipient stream-data)))
        )
        ;; Validations
        (asserts! (is-eq tx-sender (get recipient stream-data)) err-unauthorized)
        (asserts! (get is-active stream-data) err-stream-inactive)
        (asserts! (>= current-timestamp (get last-withdrawal stream-data)) err-invalid-timestamp)
        (asserts! (> withdrawable-amount u0) err-already-withdrawn)
        
        ;; Update stream
        (map-set streams stream-id
            (merge stream-data
                {
                    last-withdrawal: current-timestamp,
                    withdrawn-amount: (+ (get withdrawn-amount stream-data) withdrawable-amount)
                }
            )
        )
        
        ;; Update recipient balance
        (map-set user-balances (get recipient stream-data)
            (merge recipient-balance 
                {stx-balance: (+ (get stx-balance recipient-balance) withdrawable-amount)}
            )
        )
        
        (ok withdrawable-amount)
    )
)

;; Cancel stream (if allowed)
(define-public (cancel-stream (stream-id uint) (current-timestamp uint))
    (let
        (
            (stream-data (unwrap! (map-get? streams stream-id) err-not-found))
            (withdrawable-amount (calculate-withdrawable-amount
                (get rate-per-second stream-data)
                (get last-withdrawal stream-data)
                current-timestamp
                (get withdrawn-amount stream-data)
                (get total-amount stream-data)
                (get end-time stream-data)))
            (remaining-amount (- (get total-amount stream-data) 
                               (+ (get withdrawn-amount stream-data) withdrawable-amount)))
            (sender-balance (get-user-balance (get sender stream-data)))
            (recipient-balance (get-user-balance (get recipient stream-data)))
        )
        ;; Validations
        (asserts! (is-eq tx-sender (get sender stream-data)) err-unauthorized)
        (asserts! (get is-active stream-data) err-stream-inactive)
        (asserts! (get can-cancel stream-data) err-unauthorized)
        (asserts! (>= current-timestamp (get last-withdrawal stream-data)) err-invalid-timestamp)
        
        ;; Transfer withdrawable to recipient
        (if (> withdrawable-amount u0)
            (map-set user-balances (get recipient stream-data)
                (merge recipient-balance 
                    {stx-balance: (+ (get stx-balance recipient-balance) withdrawable-amount)}
                )
            )
            true
        )
        
        ;; Return remaining to sender and collateral
        (map-set user-balances (get sender stream-data)
            (merge sender-balance 
                {
                    stx-balance: (+ (get stx-balance sender-balance) remaining-amount),
                    btc-collateral: (+ (get btc-collateral sender-balance) (get btc-collateral stream-data))
                }
            )
        )
        
        ;; Deactivate stream
        (map-set streams stream-id
            (merge stream-data {is-active: false})
        )
        
        (ok {withdrawn: withdrawable-amount, returned: remaining-amount})
    )
)

;; Complete stream (after end time, releases collateral)
(define-public (complete-stream (stream-id uint) (current-timestamp uint))
    (let
        (
            (stream-data (unwrap! (map-get? streams stream-id) err-not-found))
            (sender-balance (get-user-balance (get sender stream-data)))
        )
        ;; Validations
        (asserts! (get is-active stream-data) err-stream-inactive)
        (asserts! (>= current-timestamp (get end-time stream-data)) err-invalid-timestamp)
        (asserts! (is-eq (get withdrawn-amount stream-data) (get total-amount stream-data)) err-invalid-params)
        
        ;; Return collateral to sender
        (map-set user-balances (get sender stream-data)
            (merge sender-balance 
                {btc-collateral: (+ (get btc-collateral sender-balance) (get btc-collateral stream-data))}
            )
        )
        
        ;; Deactivate stream
        (map-set streams stream-id
            (merge stream-data {is-active: false})
        )
        
        (ok true)
    )
)

;; Withdraw user balance
(define-public (withdraw-balance (amount uint))
    (let
        (
            (user-balance (get-user-balance tx-sender))
        )
        (asserts! (>= (get stx-balance user-balance) amount) err-insufficient-balance)
        
        (try! (as-contract (stx-transfer? amount tx-sender tx-sender)))
        
        (map-set user-balances tx-sender
            (merge user-balance 
                {stx-balance: (- (get stx-balance user-balance) amount)}
            )
        )
        (ok amount)
    )
)

;; Withdraw BTC collateral
(define-public (withdraw-collateral (amount uint))
    (let
        (
            (user-balance (get-user-balance tx-sender))
        )
        (asserts! (>= (get btc-collateral user-balance) amount) err-insufficient-balance)
        
        (try! (as-contract (stx-transfer? amount tx-sender tx-sender)))
        
        (map-set user-balances tx-sender
            (merge user-balance 
                {btc-collateral: (- (get btc-collateral user-balance) amount)}
            )
        )
        (ok amount)
    )
)

;; Read-only Functions

(define-read-only (get-stream (stream-id uint))
    (map-get? streams stream-id)
)

(define-read-only (get-balance (user principal))
    (ok (get-user-balance user))
)

(define-read-only (calculate-withdrawable (stream-id uint) (current-timestamp uint))
    (match (map-get? streams stream-id)
        stream-data
        (ok (calculate-withdrawable-amount
            (get rate-per-second stream-data)
            (get last-withdrawal stream-data)
            current-timestamp
            (get withdrawn-amount stream-data)
            (get total-amount stream-data)
            (get end-time stream-data)))
        err-not-found
    )
)

(define-read-only (get-stream-status (stream-id uint) (current-timestamp uint))
    (match (map-get? streams stream-id)
        stream-data
        (let
            (
                (is-ended (>= current-timestamp (get end-time stream-data)))
                (withdrawable (calculate-withdrawable-amount
                    (get rate-per-second stream-data)
                    (get last-withdrawal stream-data)
                    current-timestamp
                    (get withdrawn-amount stream-data)
                    (get total-amount stream-data)
                    (get end-time stream-data)))
            )
            (ok {
                is-active: (get is-active stream-data),
                is-ended: is-ended,
                withdrawn: (get withdrawn-amount stream-data),
                total: (get total-amount stream-data),
                withdrawable: withdrawable,
                collateral: (get btc-collateral stream-data)
            })
        )
        err-not-found
    )
)

(define-read-only (get-current-nonce)
    (ok (var-get stream-nonce))
)