import { useEffect } from "react";
import { createPortal } from "react-dom";
import styled from "styled-components";
import { FaExclamationTriangle, FaInfoCircle, FaTimes } from "react-icons/fa";

const Overlay = styled.div`
  position: fixed;
  inset: 0;
  background: rgba(0, 0, 0, 0.58);
  backdrop-filter: blur(4px);
  z-index: 99999;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
`;

const DialogBox = styled.div`
  width: 100%;
  max-width: 460px;
  background: var(--bg-card, #ffffff);
  color: var(--text-primary, #111827);
  border: 1px solid var(--border-color, #e5e7eb);
  border-radius: 14px;
  box-shadow: 0 24px 48px rgba(0, 0, 0, 0.28);
  overflow: hidden;
  animation: confirmModalIn 0.18s ease-out;

  @keyframes confirmModalIn {
    from {
      opacity: 0;
      transform: scale(0.96) translateY(6px);
    }
    to {
      opacity: 1;
      transform: scale(1) translateY(0);
    }
  }
`;

const Header = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 18px 20px 14px;
  border-bottom: 1px solid var(--border-color, #e5e7eb);
`;

const TitleWrap = styled.div`
  display: flex;
  align-items: center;
  gap: 10px;

  h3 {
    margin: 0;
    font-size: 1.15rem;
    font-weight: 700;
    color: var(--text-primary, #111827);
  }
`;

const IconCircle = styled.span`
  width: 34px;
  height: 34px;
  border-radius: 50%;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  font-size: 1rem;
  background: ${(props) =>
    props.$variant === "danger"
      ? "rgba(220, 38, 38, 0.12)"
      : props.$variant === "warning"
      ? "rgba(217, 119, 6, 0.14)"
      : "rgba(37, 99, 235, 0.12)"};
  color: ${(props) =>
    props.$variant === "danger"
      ? "#dc2626"
      : props.$variant === "warning"
      ? "#d97706"
      : "#2563eb"};
`;

const CloseBtn = styled.button`
  background: transparent;
  border: none;
  color: var(--color-grey-500, #6b7280);
  padding: 6px;
  border-radius: 6px;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 1rem;

  &:hover:not(:disabled) {
    background: var(--bg-surface-soft, #f3f4f6);
    color: var(--text-primary, #111827);
  }

  &:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
`;

const Body = styled.div`
  padding: 18px 20px;
  font-size: 0.96rem;
  line-height: 1.55;
  color: var(--text-secondary, var(--color-grey-600, #4b5563));
  white-space: pre-line;
`;

const Footer = styled.div`
  display: flex;
  justify-content: flex-end;
  gap: 10px;
  padding: 14px 20px 18px;
  background: var(--bg-surface-soft, #f9fafb);
  border-top: 1px solid var(--border-color, #e5e7eb);
`;

const CancelButton = styled.button`
  padding: 9px 16px;
  border-radius: 8px;
  border: 1px solid var(--border-color, #d1d5db);
  background: var(--bg-card, #ffffff);
  color: var(--text-primary, #374151);
  font-weight: 600;
  font-size: 0.9rem;
  cursor: pointer;

  &:hover:not(:disabled) {
    background: var(--bg-surface-soft, #f3f4f6);
  }

  &:disabled {
    opacity: 0.6;
    cursor: not-allowed;
  }
`;

const ConfirmButton = styled.button`
  padding: 9px 18px;
  border-radius: 8px;
  border: none;
  color: #ffffff;
  font-weight: 600;
  font-size: 0.9rem;
  cursor: pointer;
  background: ${(props) =>
    props.$variant === "danger"
      ? "#dc2626"
      : props.$variant === "warning"
      ? "#d97706"
      : "var(--color-brown, #7c2d12)"};
  transition: opacity 0.15s ease;

  &:hover:not(:disabled) {
    opacity: 0.92;
  }

  &:disabled {
    opacity: 0.6;
    cursor: not-allowed;
  }
`;

/**
 * Accessible dark/light-aware confirmation and alert dialog replacing window.confirm/alert.
 */
export default function ConfirmModal({
  isOpen,
  onClose,
  onConfirm,
  title = "Confirm Action",
  message,
  confirmText = "Confirm",
  cancelText = "Cancel",
  variant = "danger",
  isLoading = false,
  showCancel = true,
}) {
  useEffect(() => {
    if (!isOpen) return undefined;
    function handleKeyDown(e) {
      if (e.key === "Escape" && !isLoading) {
        onClose?.();
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, isLoading, onClose]);

  if (!isOpen) return null;

  const isInfo = variant === "info" || variant === "primary";

  return createPortal(
    <Overlay onClick={() => !isLoading && onClose?.()}>
      <DialogBox
        role="dialog"
        aria-modal="true"
        aria-labelledby="confirm-modal-title"
        onClick={(e) => e.stopPropagation()}
      >
        <Header>
          <TitleWrap>
            <IconCircle $variant={variant} aria-hidden="true">
              {isInfo ? <FaInfoCircle /> : <FaExclamationTriangle />}
            </IconCircle>
            <h3 id="confirm-modal-title">{title}</h3>
          </TitleWrap>
          <CloseBtn
            type="button"
            onClick={onClose}
            disabled={isLoading}
            aria-label="Close dialog"
          >
            <FaTimes />
          </CloseBtn>
        </Header>

        <Body>{message}</Body>

        <Footer>
          {showCancel && (
            <CancelButton type="button" onClick={onClose} disabled={isLoading}>
              {cancelText}
            </CancelButton>
          )}
          <ConfirmButton
            type="button"
            $variant={variant}
            disabled={isLoading}
            onClick={() => {
              if (onConfirm) {
                onConfirm();
              } else {
                onClose?.();
              }
            }}
          >
            {isLoading ? "Processing..." : confirmText}
          </ConfirmButton>
        </Footer>
      </DialogBox>
    </Overlay>,
    document.body
  );
}
