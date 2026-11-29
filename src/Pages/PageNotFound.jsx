import styled from "styled-components";
import { Link } from "react-router-dom";
import { useMoveBack } from "../Hooks/useMoveBack";

const NotFoundContainer = styled.section`
  max-width: 620px;
  margin: 6rem auto;
  padding: 4rem 2.4rem;
  text-align: center;
  background: var(--bg-card, #ffffff);
  border: 1px solid var(--border-color, #e5e7eb);
  border-radius: 16px;
  box-shadow: var(--shadow-md, 0 4px 16px rgba(0, 0, 0, 0.06));
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 1.6rem;

  .code {
    font-size: 5rem;
    font-weight: 800;
    line-height: 1;
    color: var(--color-brown, #7c2d12);
    letter-spacing: -2px;
  }

  h1 {
    font-size: 2.2rem;
    font-weight: 700;
    color: var(--text-primary, #111827);
    margin: 0;
  }

  p {
    font-size: 1.45rem;
    color: var(--text-secondary, #4b5563);
    margin: 0;
    max-width: 420px;
    line-height: 1.5;
  }

  .actions {
    display: flex;
    gap: 1.2rem;
    flex-wrap: wrap;
    justify-content: center;
    margin-top: 0.8rem;
  }
`;

const BackBtn = styled.button`
  background: var(--bg-surface-soft, #f3f4f6);
  color: var(--text-primary, #111827);
  border: 1px solid var(--border-color, #d1d5db);
  padding: 1rem 2rem;
  border-radius: 8px;
  font-size: 1.35rem;
  font-weight: 600;
  cursor: pointer;
  transition: all 0.2s ease;

  &:hover {
    background: var(--color-grey-200, #e5e7eb);
  }
`;

const HomeLink = styled(Link)`
  background: var(--color-brown, #7c2d12);
  color: #ffffff !important;
  padding: 1rem 2.2rem;
  border-radius: 8px;
  font-size: 1.35rem;
  font-weight: 600;
  text-decoration: none;
  transition: background-color 0.2s ease;

  &:hover {
    background: var(--color-brown-hover, #5c200c);
  }
`;

function PageNotFound() {
  const moveBack = useMoveBack();

  return (
    <NotFoundContainer>
      <div className="code">404</div>
      <h1>The page you are looking for could not be found</h1>
      <p>
        It may have been moved or removed. You can go back to your previous page or browse our botanical collection.
      </p>
      <div className="actions">
        <BackBtn type="button" onClick={moveBack}>
          &larr; Go back
        </BackBtn>
        <HomeLink to="/home">Back to Home</HomeLink>
      </div>
    </NotFoundContainer>
  );
}

export default PageNotFound;
