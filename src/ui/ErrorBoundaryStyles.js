import styled from "styled-components";

export const ErrorWrapper = styled.div`
  min-height: 70vh;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
  background: var(--bg-body, #f9fafb);
`;

export const ErrorCard = styled.div`
  max-width: 480px;
  width: 100%;
  background: var(--bg-card, #ffffff);
  border: 1px solid var(--border-color, #e5e7eb);
  border-radius: 14px;
  padding: 32px 28px;
  text-align: center;
  box-shadow: 0 12px 30px rgba(0, 0, 0, 0.08);
`;

export const ErrorBadge = styled.div`
  width: 52px;
  height: 52px;
  border-radius: 50%;
  background: rgba(220, 38, 38, 0.12);
  color: #dc2626;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 1.5rem;
  font-weight: 700;
  margin: 0 auto 16px;
`;

export const ErrorTitle = styled.h2`
  margin: 0 0 8px;
  font-size: 1.4rem;
  font-weight: 700;
  color: var(--text-primary, #111827);
`;

export const ErrorDescription = styled.p`
  margin: 0 0 24px;
  font-size: 0.95rem;
  line-height: 1.55;
  color: var(--color-grey-500, #6b7280);
`;

export const ErrorActions = styled.div`
  display: flex;
  gap: 12px;
  justify-content: center;
  flex-wrap: wrap;
`;

export const PrimaryErrorButton = styled.button`
  padding: 10px 20px;
  border-radius: 8px;
  border: none;
  background: var(--color-brown, #7c2d12);
  color: #ffffff;
  font-weight: 600;
  font-size: 0.92rem;
  cursor: pointer;
  transition: opacity 0.2s ease;

  &:hover {
    opacity: 0.92;
  }
`;

export const SecondaryErrorButton = styled.button`
  padding: 10px 20px;
  border-radius: 8px;
  border: 1px solid var(--border-color, #d1d5db);
  background: transparent;
  color: var(--text-primary, #374151);
  font-weight: 600;
  font-size: 0.92rem;
  cursor: pointer;

  &:hover {
    background: var(--bg-surface-soft, #f3f4f6);
  }
`;
